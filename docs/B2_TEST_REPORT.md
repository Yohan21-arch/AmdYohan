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

### Unverified integration gates

Official local startup stopped with DockerLifecycleInspectError: docker command not found (podman also not found). Neither psql nor pg_ctl was on PATH. The embedded run does not exercise the Supabase Docker image, GoTrue email delivery/password recovery, real JWT verification, PostgREST exposure or Storage HTTP. The local-only signed-session/TOTP and Storage smoke test is provided in scripts/test-local-services.mjs. Run it, the database suite and a second clean reset on a Docker-capable machine before hosted work. Browser visual performance was not rebenchmarked; this phase does not change production frontend files.

### Scope of the prototype

The importer is a release-zero rehearsal and stops if a stable record conflicts. The exporter reads published rows only; private uploads require a later trusted byte validator. The quarantine conservatively caps all uploads at 10 MiB. The 30 MiB video ceiling applies to approved media; supporting larger incoming videos requires server-side validation. The simulator verifies local artifacts and synthetic receipts; a future runner must verify real Pages bytes. Setup and release gates are in [local setup](LOCAL_SUPABASE_SETUP.md), [B2-B plan](HOSTED_SUPABASE_SETUP_PLAN.md) and [architecture](BACKEND_ARCHITECTURE.md).
