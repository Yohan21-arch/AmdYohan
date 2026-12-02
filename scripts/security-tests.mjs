import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function securityTests(db, { embedded }) {
  // Synthetic identities exist only within this rolled-back transaction.
  const ordinary = randomUUID(),
    disabled = randomUUID(),
    admin = randomUUID();
  await db.query("begin");
  try {
    // The runner login needs explicit SET membership on PostgreSQL 17.
    // Scope it to this rolled-back fixture transaction, without inheritance.
    await db.query("grant portfolio_verifier to current_user with inherit false, set true");
    for (const uid of [ordinary, disabled, admin])
      await db.query("insert into auth.users(id) values ($1)", [uid]);
    await db.query(
      "insert into private.admins(id,enabled) values ($1,false),($2,true)",
      [disabled, admin],
    );
    const project = (await db.query("select id from private.projects limit 1"))
      .rows[0].id;
    const path = "uploads/" + admin + "/" + "a".repeat(64) + ".webp";
    await db.query(
      "insert into storage.objects(bucket_id,name) values ('portfolio-private',$1)",
      [path],
    );
    await db.query(
      "insert into private.qualifications(key,title,detail,position) values ('fixture','Fixture','Only local',999)",
    );
    async function expectError(sql, params = [], codes = ["42501"], message) {
      await db.query("savepoint denied");
      try {
        await db.query(sql, params);
        assert.fail("Unexpected success: " + sql);
      } catch (e) {
        assert(codes.includes(e.code), String(e.message));
        if (message) assert.equal(e.message, message);
      } finally {
        await db.query("rollback to savepoint denied");
        await db.query("release savepoint denied");
      }
    }
    for (const [role, uid, aal, allowed] of [
      ["anon", ordinary, "aal1", false],
      ["authenticated", ordinary, "aal2", false],
      ["authenticated", disabled, "aal2", false],
      ["authenticated", admin, "aal1", false],
      ["authenticated", admin, "aal2", true],
    ]) {
      await db.query("set local role " + role);
      await db.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({ sub: uid, aal, role }),
      ]);
      if (role === "anon") await expectError("select id from private.projects");
      else {
        assert.equal(
          (await db.query("select id from private.projects")).rows.length,
          allowed ? 6 : 0,
        );
        assert.equal(
          (
            await db.query(
              "select id from private.qualifications where state='draft'",
            )
          ).rows.length,
          allowed ? 1 : 0,
        );
        assert.equal(
          (
            await db.query(
              "update private.qualifications set title='Updated fixture' where key='fixture' returning id",
            )
          ).rows.length,
          allowed ? 1 : 0,
        );
      }
        if (!allowed)
          await expectError("select public.approve_portfolio_release($1,null,$2,$3)", [
          randomUUID(),
          "1".repeat(64),
          "a".repeat(40),
        ]);
      for (const sql of [
        "select * from private.admins",
        "update private.admins set enabled=true",
        "select * from private.audit_logs",
        "select * from private.enquiries",
        "update private.publish_history set stage='verified'",
        "update private.projects set state='published'",
        "delete from private.projects",
      ])
        await expectError(sql);
      const insert =
        "insert into private.projects(slug,title,category,featured,position,cover_id,cover_alt,summary,description,status_label,role,project_date,date_label,stack) select 'fixture','Fixture',category,false,99,cover_id,cover_alt,summary,description,status_label,role,project_date,date_label,stack from private.projects where id=$1 returning id";
      if (allowed)
        assert.equal((await db.query(insert, [project])).rows.length, 1);
      else if (role === "anon") await expectError(insert, [project]);
      else assert.equal((await db.query(insert, [project])).rows.length, 0);
      if (!allowed)
        await expectError(
          "insert into private.qualifications(key,title,detail,position) values ('forbidden','x','y',0)",
        );
      assert.equal(
        (
          await db.query("select name from storage.objects where name=$1", [
            path,
          ])
        ).rows.length,
        allowed ? 1 : 0,
      );
      const deleteProbe = "delete from storage.objects where name=$1 returning id";
      if (embedded) {
        assert.equal((await db.query(deleteProbe, [path])).rows.length, 0);
      } else {
        await expectError(deleteProbe, [path], ["42501"],
          "Direct deletion from storage tables is not allowed. Use the Storage API instead.");
      }
      const upload =
        "insert into storage.objects(bucket_id,name) values ($1,$2)";
      await expectError(upload, ["portfolio-public", path]);
      const newPath = path.replace("aaaa.webp", "bbbb.webp");
      if (allowed) {
        await db.query(upload, ["portfolio-private", newPath]);
        await expectError(upload, ["portfolio-private", newPath], ["23505"]);
        assert.equal(
          (
            await db.query(
              "update storage.objects set name=$1 where name=$2 returning id",
              [path, newPath],
            )
          ).rows.length,
          0,
        );
      } else await expectError(upload, ["portfolio-private", newPath]);
      await db.query("reset role");
      assert.equal((await db.query("select id from storage.objects where bucket_id='portfolio-private' and name=$1",[path])).rows.length,1);
    }
    await expectError(
      "update private.case_studies set project_id=$1 where id=(select id from private.case_studies limit 1)",
      [randomUUID()],
      ["23503"],
    );
    await expectError(
      "update private.projects set slug='oxygen-salon' where slug='bhraman'",
      [],
      ["23505"],
    );
    await expectError(
      "update private.projects set state='unknown'",
      [],
      ["22P02"],
    );
    await expectError(
      "update private.media_assets set width=-1 where mime='image/webp'",
      [],
      ["23514"],
    );
    await expectError(
      "delete from private.projects where id=$1",
      [project],
      ["23514", "23503"],
    );
    await db.query(
      "update private.projects set state='draft' where slug='bhraman'",
    );
    await expectError(
      "insert into private.publish_history(request_key,snapshot_sha256,source_commit) values ($1,$2,$3)",
      [randomUUID(), "1".repeat(64), "a".repeat(40)],
      ["23514"],
    );
    await db.query("set local role portfolio_verifier");
    await expectError("select id from private.admins");
    await db.query("reset role");
    const missing = (
      await db.query(
        "select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and relkind='r' and not relrowsecurity",
      )
    ).rows;
    assert.deepEqual(missing, []);
  } finally {
    await db.query("rollback");
  }
}
