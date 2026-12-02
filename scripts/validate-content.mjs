import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { local, read, tables, hash, migrationFiles } from "./local.mjs";
import { parseContent } from "./source.mjs";
import { importContent } from "./import-content.mjs";
import { exportContent, safeURL, serialize } from "./export-content.mjs";
import { securityTests } from "./security-tests.mjs";
import { snapshot as inspectSnapshot } from "./snapshot.mjs";
import { mkdirSync, mkdtempSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";

function digest(dir) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) =>
      join(e.parentPath, e.name)
        .slice(dir.length + 1)
        .replaceAll("\\", "/"),
    )
    .sort();
  return hash(
    JSON.stringify(files.map((f) => [f, hash(readFileSync(join(dir, f)))])),
  );
}
async function verify(db, embedded = false) {
  await importContent(db);
  async function ids() {
    return Promise.all(
      tables.map(async (t) =>
        (
          await db.query("select id from private." + t + " order by id")
        ).rows.map((r) => r.id),
      ),
    );
  }
  const first = await ids();
  await importContent(db);
  assert.deepEqual(await ids(), first);
  assert.deepEqual(
    first.map((rows) => rows.length),
    [30, 1, 2, 6, 3, 7, 5, 1, 3, 5, 5, 4 + 1, 1],
  );
  const snapshot = await exportContent(db),
    expected = parseContent();
  for (const p of expected.projects) p.featured ??= !!p.caseStudy;
  assert.deepEqual(snapshot.data, expected);
  assert.equal(snapshot.pages.length, 5);
  const releaseRoot=mkdtempSync(join(tmpdir(),"portfolio-release-test-"));
  const staged=join(releaseRoot,"site");
  mkdirSync(staged);
  const approved=inspectSnapshot(snapshot.out,staged);
  assert.equal(inspectSnapshot(staged).digest,approved.digest);
  writeFileSync(join(staged,".env"),"synthetic", {flag:"wx"});
  assert.throws(()=>inspectSnapshot(staged),/Unexpected snapshot entry/);
  unlinkSync(join(staged,".env"));
  assert.equal(inspectSnapshot(staged).digest,approved.digest);
  const html=readFileSync(join(staged,"index.html"),"utf8");
  writeFileSync(join(staged,"index.html"),html+"<!-- modified -->");
  assert.notEqual(inspectSnapshot(staged).digest,approved.digest);
  writeFileSync(join(staged,"index.html"),html);
  assert.equal(inspectSnapshot(staged).digest,approved.digest);
  await assert.rejects(exportContent(db,{draftIds:{services:["00000000-0000-0000-0000-000000000000"]}}),/Missing selected draft/);
  const {rows:[service]}=await db.query("select id from private.services order by position limit 1");
  await db.query("update private.services set state='draft' where id=$1",[service.id]);
  try{
    assert.equal((await exportContent(db,{draftIds:{services:[service.id]}})).data.projects.length,expected.projects.length);
    assert.equal(digest((await exportContent(db,{draftIds:{services:[service.id]}})).out),digest(snapshot.out));
  } finally {await db.query("update private.services set state='published' where id=$1",[service.id])}
  const fingerprint = digest(snapshot.out);
  assert.equal(digest((await exportContent(db)).out), fingerprint);
  assert(!serialize({ title: "</script><em>&" }).includes("<"));
  assert.throws(() => safeURL("javascript:alert(0)"));
  await securityTests(db, { embedded });
  await db.query(
    "update private.projects set title=title||' <em>local & rehearsal</em>' where slug='bhraman'",
  );
  let revised;
  try {
    const changed = await exportContent(db);
    const caseHTML = readFileSync(join(changed.out, "work/bhraman/index.html"), "utf8");
    assert(caseHTML.includes("&lt;em&gt;local &amp; rehearsal&lt;/em&gt;"));
    assert(!caseHTML.includes("<em>local & rehearsal</em>"));
    revised = digest(changed.out);
  } finally {
    await db.query(
      "update private.projects set title='Bhraman' where slug='bhraman'",
    );
  }
  assert.notEqual(revised, fingerprint);
  assert.equal(digest((await exportContent(db)).out), fingerprint);
  // Exercise simulated release transitions in a transaction; rollback means
  // this rehearsal leaves neither approvals nor fixture edits in local data.
  await db.query("begin");
  try {
    // The runner login needs explicit SET membership on PostgreSQL 17.
    // Scope it to this rolled-back fixture transaction, without inheritance.
    await db.query("grant portfolio_verifier to current_user with inherit false, set true");
    const verify = async (id, d) => {
      await db.query("set local role portfolio_verifier");
      await db.query("select private.verify_release($1,$2,$3)", [
        id,
        d,
        "local-simulation",
      ]);
      await db.query("reset role");
    };
    const uid = randomUUID();
    await db.query("insert into auth.users(id) values ($1)", [uid]);
    await db.query("insert into private.admins(id) values ($1)", [uid]);
    let previous = null;
    for (const d of [fingerprint, revised, fingerprint]) {
      await db.query("set local role authenticated");
      await db.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({ sub: uid, aal: "aal2", role: "authenticated" }),
      ]);
      const result = await db.query(
        "select public.approve_portfolio_release($1,$2,$3,$4) as id",
        [randomUUID(), previous, d, "70c8a689c4c33885096ccaada58924a21d6e60a6"],
      );
      await db.query("reset role");
      const gate = async digest => (await db.query("select private.release_ready($1,$2,$3) as ok",
        [result.rows[0].id,digest,"70c8a689c4c33885096ccaada58924a21d6e60a6"])).rows[0].ok;
      await db.query("grant portfolio_release_reader to current_user with inherit false, set true");
      await db.query("set local role portfolio_release_reader");
      assert.equal(await gate(d),true);
      assert.equal(await gate("0".repeat(64)),false);
      await db.query("reset role");
      previous = result.rows[0].id;
      await verify(previous, d);
      assert.equal(await gate(d),false);
      await db.query("savepoint immutable_release");
      await assert.rejects(db.query("update private.publish_history set pages_ref='changed' where id=$1",[previous]),
        error=>error.message.includes("Immutable approval"));
      await db.query("rollback to savepoint immutable_release");
      assert.equal(
        (await db.query("select active_release_id from private.site_settings"))
          .rows[0].active_release_id,
        previous,
      );
    }
  } finally {
    await db.query("rollback");
  }
  console.log(
    "PASS: repeat import, stable IDs/counts, five routes, content parity, role policies, immutable artifact digest and simulated rollback:",
    fingerprint,
  );
}
if (process.argv.includes("--embedded")) {
  for (let build = 0; build < 2; build++) {
    const db = new PGlite();
    try {
      await db.exec(read("supabase/tests/embedded-platform.sql"));
      for (const f of migrationFiles())
        await db.exec(read("supabase/migrations/" + f));
      await verify(db, true);
    } finally {
      await db.close();
    }
  }
} else await local(verify);
