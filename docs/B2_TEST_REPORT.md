# B2-A validation report

Baseline main 70c8a689c4c33885096ccaada58924a21d6e60a6. Foundation branch starts from B1 a6bbb0e943a935591c3c038eb7438b8600723974. No production endpoint or publication operation was used. Tests run on Windows, Node 24.20.0, npm 11.19.0 and PGlite 0.6.1. Local Supabase CLI 3.4.0 initialized the project and read the committed TOML config.

| Check | Result and evidence |
|---|---|
| Clean rebuild | All four production-candidate SQL files applied in order to two independent empty embedded PostgreSQL instances with synthetic Auth/Storage platform objects. |
| Repeatable import | Each instance imported twice, compared UUID sets and existing field values, and retained identical counts: 30 media, one profile, two articles, six projects, three cases, seven gallery/video records, five homepage certificates, one qualification, three skills, five achievements, five services, five social/CTA links and one settings row. |
| Data parity | Export deep-equaled the parsed portfolioContent baseline after normalizing the implicit featured default. Undated achievements, optional certificate anchors and the omitted Trailmind workflow survived. |
| Static build | Fresh isolated 43-file bundles covered the homepage, all three cases and one writing page. Checked local HTML source/link/poster targets, asset bytes and baseline content. JSON escaping and generator HTML escaping passed, as did rejection of a non-HTTPS script URL. Identical baseline bundle SHA-256 manifest digest on both rebuilds: 10c9e8fc365b1c91b4939f6b8fe73025407ac20f253bde731e275ae2131730f7. This is a content hash for this checkout's bytes, not a Pages deployment reference. |
| Database policy matrix | Simulated anon, ordinary authenticated, disabled admin, AAL1 admin, AAL2 admin and verifier. Verified catalog filtering, draft writes by authorized admin, denial of protected states, membership, deletes, enquiries and audit reads. All application tables had RLS enabled. |
| Integrity | FK failure, duplicate slug, invalid state, malformed dimensions, protected physical deletion and approval with an unpublished parent all rejected. |
| Storage SQL | Unauthorized private reads and uploads, public insertion, object replacement and deletion denied. Authorized quarantine insert/read succeeded. Tested grants/policies against fixture tables; actual gateway and Storage semantics require the service test. |
| Release rehearsal | Generated a distinct artifact after a synthetic title edit, restored baseline, approved and verified baseline → revised → baseline receipts using separate owner and verifier roles. No network publisher or live token involved. |

### Original B2-A workstation limitation

Official local startup stopped with DockerLifecycleInspectError: docker command not found (podman also not found). Neither psql nor pg_ctl was on PATH. The embedded run does not exercise the Supabase Docker image, GoTrue email delivery/password recovery, real JWT verification, PostgREST exposure or Storage HTTP. The local-only signed-session/TOTP and Storage smoke test is provided in scripts/test-local-services.mjs. Run it, the database suite and a second clean reset on a Docker-capable machine before hosted work. Browser visual performance was not rebenchmarked; this phase does not change production frontend files.

### Scope of the prototype

The importer is a release-zero rehearsal and stops if a stable record conflicts. The exporter reads published rows only; private uploads require a later trusted byte validator. The quarantine conservatively caps all uploads at 10 MiB. The 30 MiB video ceiling applies to approved media; supporting larger incoming videos requires server-side validation. The simulator verifies local artifacts and synthetic receipts; a future runner must verify real Pages bytes. Setup and release gates are in [local setup](LOCAL_SUPABASE_SETUP.md), [B2-B plan](HOSTED_SUPABASE_SETUP_PLAN.md) and [architecture](BACKEND_ARCHITECTURE.md).

### B2-A.1 full-stack integration, December 1, 2026

[Actions run 46626235673](https://github.com/Yohan21-arch/AmdYohan/actions/runs/46626235673) succeeded for [commit 7565173](https://github.com/Yohan21-arch/AmdYohan/commit/75651739bf92eee6f3aeb2ffbc0edb8ebb6d9b6b). The GitHub-hosted Ubuntu 24.04 runner (image 20261122.23.1) ran Node 24.20.0 and Supabase CLI 3.4.0 with PostgreSQL major 17. Locked script dependencies were pg 8.23.1, PGlite 0.6.1, acorn 8.19.0, cheerio 1.2.0 and image-size 2.2.0. The full-stack runs used pg against the runner-local database.

| Verification | Observed outcome in both clean builds |
|---|---|
| Database and export | Reset applied the migrations. Importing twice preserved IDs and counts. All five routes, content parity, integrity checks, owner approval, restricted verifier and simulated rollback passed. Both Linux builds produced manifest digest 62ced9b951a3f5a4e31b63616de502e1ad119554f0bf598c907fb11c39d7ae77. |
| Real Auth and PostgREST | Public registration returned signup_disabled. A disposable user's password login and signed-token identity lookup succeeded. PostgREST refused the private schema with PGRST106. Ordinary user and AAL1 admin uploads were denied. Actual TOTP enrollment, challenge verification and AAL2 access passed; disabling membership revoked private reads. |
| Real Storage HTTP | MFA quarantine upload and authorized listing/read succeeded. Private data was hidden from unauthorized requests. Duplicate upload, overwrite, deletion, cross-bucket copy/move and client public upload checks passed. The original bytes remained identical and no unauthorized destination appeared. Approved synthetic public bytes were readable. |
| Cleanup | The always-run container stop step succeeded. No credentials, raw logs or database dumps were uploaded as workflow artifacts. |

**Harness corrections.** The [original failure](https://github.com/Yohan21-arch/AmdYohan/actions/runs/46429976913) showed real Storage rejects direct SQL deletion with 42501 and a specific trigger message. The real-stack probe now requires that exact denial, while the embedded probe still requires zero rows. Both check that the fixture survives. The [next run](https://github.com/Yohan21-arch/AmdYohan/actions/runs/46624398434) exposed PostgreSQL's explicit SET-role membership requirement. The test login now receives non-inheriting verifier membership only inside the two rolled-back fixture transactions. Neither correction changed migrations, application grants, Storage triggers or production policies.

These runs establish runner-local service behavior. Hosted configuration, email delivery/recovery and a production deployment were outside the test.