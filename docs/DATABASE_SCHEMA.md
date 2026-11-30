# Implemented PostgreSQL schema

The authoritative column definitions (types, nullability, defaults, constraints, FK behavior and indexes) are in [catalog DDL](../supabase/migrations/20261130000100_catalog.sql). [Permissions](../supabase/migrations/20261130000200_access.sql), [Storage policies](../supabase/migrations/20261130000300_storage.sql) and [release approval](../supabase/migrations/20261130000400_approval.sql) are separate migrations.

| Private tables | Identity, relations and use |
|---|---|
| profile, site_settings | UUID plus unique checked singleton. Profile references the portrait; settings carry the full GitHub Pages base, services quotation and active-release FK. |
| media_assets | UUID, unique asset key/version and bucket/path, digest, byte length, allowed MIME, dimensions and optional original-asset FK. Existing approved files retain their repository-relative names. |
| projects, case_studies, project_media | Unique stable project slug and checked category, explicit selection/order, cover FK, one case per project, ordered gallery per case, optional article reference and one video with poster. |
| certificates, achievements | Stable keys; legacy optional unique anchors, homepage pins default false, separate preview/full asset FKs and verification URL. An achievement can reference one public anchor/article/external destination. Undated events remain NULL. |
| qualifications, skills, services, articles, social_links | Ordered collections with stable keys or slugs. Skills reference one evidence source. Internal article templates and external destinations are mutually exclusive. Social placement distinguishes primary, tile, share and freelance actions. |
| admins | Auth UUID membership with enabled flag. Membership deletion after Auth deletion revokes future checks. |
| publish_history | Approval ID, unique request key, previous-release FK, approver, source commit, immutable digest, stage, Pages receipt and verification timestamp. |
| audit_logs, enquiries | Private action/entity/request metadata separate from reserved visitor messages. Enquiry fields have content length, status, closure and expiry checks. B2-A provides no intake API. |

All twelve editorial tables have timestamps and draft/published/archived state. Generated UUIDs are the default; only the approved migration importer supplies deterministic IDs. FK and lookup indexes support join and sort paths. Final output validates visible ordering and collision-free delivery names. Dependency validation runs during export and again at approval for catalog FKs. Catalog deletion is blocked, including previously published rows. Use a later reviewed retention process for physical cleanup.

```mermaid
erDiagram
  AUTH_USERS ||--o| ADMINS : authorizes
  ADMINS o|--o{ PUBLISH_HISTORY : approves
  PUBLISH_HISTORY o|--o| SITE_SETTINGS : active
  PUBLISH_HISTORY o|--o{ AUDIT_LOGS : records
  MEDIA_ASSETS ||--o{ PROFILE : portrait
  MEDIA_ASSETS ||--o{ PROJECTS : cover
  MEDIA_ASSETS ||--o{ CERTIFICATES : credential
  MEDIA_ASSETS o|--o{ MEDIA_ASSETS : variant
  PROJECTS ||--o| CASE_STUDIES : describes
  CASE_STUDIES ||--o{ PROJECT_MEDIA : orders
  MEDIA_ASSETS ||--o{ PROJECT_MEDIA : illustrates
  ARTICLES o|--o{ CASE_STUDIES : annotates
  PROJECTS o|--o{ SKILLS : demonstrates
  ARTICLES o|--o{ ACHIEVEMENTS : documents
  CERTIFICATES o|--o{ ACHIEVEMENTS : anchors
```

### Implementation differences from B1

- Single Pages destination. canonical_base includes the repository path. Approval starts the immutable release row; private candidates and bundles are filesystem artifacts in this rehearsal. The verifier is a NOLOGIN role with one callable operation. There is no live release runner.
- Repository is a third provenance label for approved baseline media, not a Storage bucket. It supports trusted logo/cursor SVGs without permitting SVG uploads. New uploads enter an owner-specific quarantine. Client writes to public media are denied.
- Trailmind has no workflow list. Nullable case workflow preserves omission. Article body, service layout and cinematic elements remain reviewed templates. Featured status is always explicit after migration.
- The exporter builds complete published rows; draft revision overlays and live editing of existing published rows are deferred. Retained artifacts preserve prior releases. Narrow draft-only editing is available over trusted SQL; no dashboard or public editorial RPC surface is exposed.
- B2-A reserves enquiries, internal admin settings, membership and logs without granting dashboard access to them. Site settings have updated_at; immutable media provenance uses stable version, digest and updated_at rather than a second created timestamp. No background purge or retention job runs yet.
