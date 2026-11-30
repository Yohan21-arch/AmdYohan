# Local setup

Use Node 24, npm, a Docker-compatible runtime and the official Supabase CLI (3.4.0 used here). Run from the feature checkout. Local SDK/tool dependencies are in scripts/ and never enter public output. The repository config uses project ID amdyohan-local and exposes only public in PostgREST. The application schema is private. No link or hosted credentials are needed. [Supabase local workflow](https://supabase.com/docs/guides/local-development/cli/getting-started)

```powershell
npm ci --prefix scripts
node scripts/validate-content.mjs --embedded
supabase start
supabase db reset
# Supply LOCAL_DB_PASSWORD privately for the disposable local postgres user.
node scripts/import-content.mjs
node scripts/import-content.mjs
node scripts/export-content.mjs
node scripts/validate-content.mjs
supabase db reset
node scripts/validate-content.mjs
supabase stop
```

CLI 3.4.0 targets the local stack by default. Omit the remote flag. The database adapter fixes the address at 127.0.0.1:54322. Run only against this checkout's disposable local stack. Each build creates a new ignored .local/export-* directory. The validator briefly changes a baseline project title in the disposable database to generate a different artifact and restores it. Keep fixture authentication claims inside the test transaction. The embedded command creates two independent in-memory PostgreSQL engines with minimal test definitions for auth.users, JWT claim readers, roles and Storage tables. It exercises the actual migrations and policies. It cannot verify service-side JWT validation, buckets over HTTP, MFA challenges or Docker images.

**Full-stack gates.** Verify local signups and anonymous sign-in are disabled, invite synthetic users, use randomly generated local passwords, enroll TOTP, and exercise the role matrix with signed tokens. Verify private-object GET, list, insert, overwrite, move and delete through Storage HTTP; check that unpublished bytes cannot be fetched via public URLs. Check successful private upload plus denied public promotion. Run this suite on a clean full stack before considering hosted application.

After starting the full local stack, set LOCAL_ANON_KEY and LOCAL_SERVICE_KEY privately from the local CLI status, then run `node scripts/test-local-services.mjs`. It uses loopback-only HTTP, a random disposable email/password, an ephemeral TOTP enrollment and service-side cleanup. Never use hosted keys.
