# Security and privacy design

### Identity and recovery

Disable signups, anonymous sign-in and unneeded identity providers. Invite only the owner through a trusted operator. Auth sign-in identifies a user; a separate enabled row in private.admins authorizes actions. Never grant privileges from a URL, client flag or editable user metadata. Require verified MFA (JWT aal2) for administration, publication, media access and enquiry reads. Enroll MFA before provisioning privileges. Disable the membership row to revoke access independently of token expiry. Operator-only recovery verifies ownership out of band, revokes affected sessions/factors, and requires re-enrollment. Password resets use short-lived, single-use Auth links with exact HTTPS redirect allowlisting, generic responses and rate limits. Keep recovery details out of logs. [Supabase MFA](https://supabase.com/docs/guides/auth/auth-mfa)

### Database and API policy matrix

Keep base schemas outside the Data API exposure list. Revoke schema/table/function defaults from PUBLIC, anon and authenticated. Enable RLS on all application tables, including private ones. The admin client calls allowlisted RPCs or server endpoints. Propagate the user's verified JWT for ordinary edits; do not silently convert every call to a service-role request. Where definer functions are essential use a dedicated non-login owner with narrow grants, qualified object names, fixed search_path, explicit EXECUTE grants and audited parameters. Avoid recursive admins policies by using a narrow internal membership predicate. Test role grants and RLS together. [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)

| Data | Anonymous / visitor | Authorized admin with MFA | Server identities |
|---|---|---|---|
| profile, projects, case_studies, project_media, certificates, qualifications, skills, achievements, articles, services, social_links | No base-table access | SELECT drafts through scoped operations. INSERT/UPDATE require enabled membership in WITH CHECK, UPDATE/DELETE also require USING. Delete only eligible unreferenced drafts. | Builder reads consistent revisions. Publisher alone marks approved content published or archived for delivery. |
| media_assets | No base-table access | Read metadata, request private upload, edit contextual metadata through validated operations | Validation service owns byte metadata and public promotion. |
| admins | None | Read own membership through predicate; no membership writes | Trusted operator provisions, disables and removes members. |
| site_settings | None | Read and edit allowlisted editorial fields | Release coordinator alone changes hosting-related release pointer. |
| publish_history | None | Read status, request preview, approve exact digest via RPC | Coordinator alone updates host states and finalizes releases. |
| audit_logs | None | Read redacted events; no direct writes, edits or deletes | DB triggers or narrow routines append actions; distinct maintenance role handles retention. |
| enquiries | No SELECT/INSERT/UPDATE/DELETE | Read, close or delete via scoped operations | Intake role can insert validated fields only. Purge role deletes expired records. |

Browser roles cannot set protected state columns even if a row policy matches. Enforce column grants or command-specific routines. Optional anonymous projection: expose a read-only function returning only whitelisted fields from the immutable active snapshot, reject caller-supplied release IDs, and return nothing before first publication. Never serve joins over mutable drafts, preview URLs, audit metadata or historical releases through this function. Build the effective dependency graph before projection. Disallow public children of unpublished parents, unpublished previews, dangling achievement anchors and unpublished case references. An asset referenced by multiple public items remains public until every release retaining it expires. Public bytes previously downloaded cannot be revoked.

### Storage lifecycle

| Bucket | Read | Upload | Update / remove |
|---|---|---|---|
| portfolio-private | Authorized admin or builder; narrowly scoped short-lived signed preview URLs | MFA admin requests a server-assigned path; one-time upload authorization limited to that path. Separate prefixes for uploads, preview and release archives. | Immutable accepted objects. Replace by a new version; maintenance role removes failed/stale uploads and unreferenced expired versions. |
| portfolio-public | Public object delivery by known URL; deny anonymous listing and all anonymous writes | Publisher only, after approval, from validated private bytes | Disable client upserts, moves and deletes. Maintenance role removes only after reference and rollback checks. |

Public bucket downloads bypass read policies. Revoking a database row does not hide its object. Use Storage policies on storage.objects for authenticated operations, constrain bucket and path, and never manipulate its metadata tables directly. Ordinary admins must not be able to copy or move private data into the public bucket. [Supabase bucket access model](https://supabase.com/docs/guides/storage/buckets/fundamentals)

Proposed limits for new editorial uploads: JPEG, PNG or WebP up to 10 MiB and 24 megapixels; MP4 up to 30 MiB with bounded dimensions, duration and decode cost. Enforce limits at bucket and server. Verify decoded format, dimensions, duration, content length and digest; strip image metadata and generate bounded previews without upscaling. Reject executable formats, HTML and new SVG uploads; existing source-controlled brand/cursor SVGs stay in the trusted frontend. Full-resolution certificates remain linked separately from previews. Keep original bytes private if they carry metadata; publish a verified full-size rendition. Proposed object name: asset UUID/version/digest.ext, independent of user filename. Bind all variants to the source, record dimensions, MIME, byte length and hash. Authorize uploads before signing, quarantine until validation, and prune orphans after a grace period.

### Future enquiry endpoint

Use an Edge Function for a single-purpose POST. Reject oversized bodies before parsing (proposed 12 KiB), enforce content type, validate name/email/message against the dictionary, normalize whitespace and reject control characters. Apply platform and server-side burst limits plus a global ceiling before insertion. Starting policy: five attempts per ten minutes per short-lived keyed network identifier; tune for shared networks. Use a honeypot and a challenge only if abuse warrants it. Bound requests atomically, trust only platform-provided network identity, rotate the keyed hash and expire counters promptly. CORS limits allowed browser origins; it is not authorization or a spam control. Fail closed when validation/rate limiting is unavailable. Return generic responses without echoing messages. Use parameterized writes, escape message text on display, prohibit HTML, attachments and automatic outbound mail in the initial design. No raw messages, tokens, full IPs or email addresses in audit or function logs. Default retention proposed at 90 days, subject to owner approval including backup expiry. Staff read access is private and logged.

### B2 acceptance checks

Exercise anonymous, signed-in non-admin, disabled admin, admin without MFA, MFA admin, and narrow server roles. Prove denied direct table and Storage writes, private path access, protected-column changes, and lookups by guessed draft/parent/variant IDs. Test that editing a published parent leaves its previous release intact; publishing cannot expose a child or archived dependency accidentally. Verify recovery, disabled membership, pruning, partial-host recovery and rollback with synthetic fixtures in isolation. Audit events should identify actions and revisions without capturing private content.
