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
        "select private.approve_release($1,$2,$3,$4) as id",
        [randomUUID(), previous, d, "70c8a689c4c33885096ccaada58924a21d6e60a6"],
      );
      await db.query("reset role");
      previous = result.rows[0].id;
      await verify(previous, d);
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
