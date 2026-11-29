# Database design

Proposed PostgreSQL schema for review before B2. This dictionary describes constraints for future migrations. The editable catalog and release ledger belong in a private schema. Public sites consume files. An optional read API may expose only the active approved snapshot through a narrow projection.

## Reading the dictionary

Every row below has `id uuid primary key default gen_random_uuid()` except admins, whose UUID primary key is its Auth user ID. Every column is NOT NULL with no default unless marked `?` (nullable, default NULL) or assigned a default. Unqualified strings are PostgreSQL `text`. All timestamps are `timestamptz`. Named references are UUID foreign keys. Default foreign-key deletion is RESTRICT; exceptions are stated below. Index all referencing foreign keys unless a listed unique or composite index already covers their leading column. Primary keys and UNIQUE constraints supply their own indexes.

All twelve content tables, including media_assets, have `state text = 'draft'` checked against draft, published, archived; `updated_at timestamptz = now()` set by a DB trigger on each update. State is editorial intent at capture time. Immutable releases determine what the public actually sees. Editing a published row creates draft intent; earlier public bytes survive. The release builder starts from the last approved manifest and applies explicitly selected promotions and withdrawals by ID. It does not drop an existing public item just because someone is drafting its replacement.

All ordered collections below use `position integer` (required, >=0). Read by position, then UUID for deterministic tie breaking. Index (state,position,id) for top-level ordered lists, (case_study_id,position,id) for media. Reject duplicate positions within each visible collection at release validation. Public slugs use lowercase ASCII letters, digits and single hyphens; enforce uniqueness, nonempty values, and immutability after first release. All required editorial text is nonblank. Constrain URLs to approved HTTPS destinations or validated local references as specified in SECURITY. Empty arrays are allowed except where a minimum is specified. Reject blank array elements. Unlisted columns have no additional uniqueness or secondary indexes.

## Editorial catalog

| Table | Columns in addition to shared columns | Keys, checks and relationships |
|---|---|---|
| profile | singleton boolean = true, name text, intro text, bio text[], availability text, portrait_id → media_assets, portrait_alt text, quote_text text, quote_author text, email text | UNIQUE(singleton), CHECK(singleton); bio contains at least one paragraph; validate email length and syntax. Singleton anchors a single portfolio. |
| projects | slug text, title text, category text, featured boolean, position integer, cover_id → media_assets, cover_alt text, summary text, description text, live_url text?, repository_url text?, status_label text, role text, project_date date, date_label text, stack text[] | UNIQUE(slug); category in web-design, web-app, ai-tool, game. Index (category,position). Preserve labels and stack order. featured is explicit on import. |
| case_studies | project_id → projects, lead text, shipped text, goal text, decision text, result text, workflow text[], cover_caption text, note_article_id → articles?, writeup_url text? | UNIQUE(project_id); route inherits project slug. Use project cover and its context alt. Physical deletion restricted while gallery rows exist. |
| project_media | case_study_id → case_studies, asset_id → media_assets, poster_id → media_assets?, kind text, alt text?, caption text, position integer | kind in image, video; images require alt and forbid posters. Validate image/video/poster MIME and intrinsic dimensions. Partial UNIQUE(case_study_id) for video while the renderer supports one per study. |
| certificates | key text, anchor text?, title text, detail text, badge boolean = false, on_homepage boolean = false, position integer, full_id → media_assets, preview_id → media_assets?, alt text, verify_url text?, verify_label text? | UNIQUE(key), UNIQUE(anchor); optional anchor validates as slug; key remains internal when historic anchor absent. Label requires a verification URL. Validate preview aspect ratio and width descriptor. Index (on_homepage,position). |
| qualifications | key text, title text, detail text, position integer | UNIQUE(key); preserve the existing detail line verbatim. |
| skills | key text, label text, evidence text, project_id → projects?, evidence_url text?, position integer | UNIQUE(key); exactly one evidence target. Project reference resolves to its published case route, external URL to an approved site. |
| achievements | key text, title text, detail text, achieved_on date?, certificate_id → certificates?, article_id → articles?, external_url text?, link_label text?, position integer | UNIQUE(key); at most one target, link label required exactly when a target exists. Certificate targets require a public anchor. Undated milestones remain undated. |
| articles | slug text, title text, article_date date, summary text, link_label text, kind text, external_url text?, position integer, template_key text? | UNIQUE(slug); kind in internal, external. Internal requires known repository template key and NULL external URL; external requires HTTPS URL and NULL template key. UNIQUE(template_key). Body, figure alt, captions and inline links remain template-owned in B2. |
| services | key text, title text, description text, position integer | UNIQUE(key). Quote and shared CTA are singleton settings. |
| social_links | key text, label text, placement text, icon_key text?, url text, position integer | UNIQUE(key); placement in primary, tile, share, freelance. Allowlist icon keys from portfolio.js. Only tile entries are emitted in contact.profiles. |
| media_assets | asset_key text, version integer, bucket text, object_path text, delivery_path text?, mime text, bytes bigint, sha256 text, width integer?, height integer?, source_id → media_assets?, created_at timestamptz = now() | UNIQUE(asset_key,version), UNIQUE(bucket,object_path); version >=1, bytes >0, lowercase 64-hex digest. width and height positive together; require both for raster images. Validate simple relative paths, disallow self or cyclic variants, enforce immutable bytes. Draft/private and promoted/public objects use separate records or versions. delivery_path is the site's relative output name; it must be unique within a release, but may recur across versions. |

Keys introduced for previously anonymous rows support idempotent import. They do not add DOM IDs. Existence of a referenced row alone never makes it eligible for publication. At capture validate all referenced records against the effective release, including project → case, achievement → certificate/article, skill → case, media → parent, note links and video posters. Archiving or deleting a parent removes its children from the next approved release or blocks release if an inbound link remains. Prefer archive; physically delete unreferenced drafts only. A published asset also needs release-retention checks beyond relational FKs.

## Operations and private records

These tables have no editorial state, ordering or shared timestamps unless listed. No anonymous table access.

| Table | Columns | Constraints, indexes, retention and authority |
|---|---|---|
| admins | id uuid PK → auth.users ON DELETE CASCADE, enabled boolean = true, created_at timestamptz = now() | Single admin capability; explicit provisioning by a trusted operator. No client membership writes. Removing membership immediately denies future authorized requests. |
| site_settings | singleton boolean = true, canonical_origin text, service_quote text, service_quote_author text, service_quote_source_title text, service_quote_source_url text, active_release_id → publish_history?, updated_at timestamptz = now() | UNIQUE(singleton), CHECK(singleton); origin HTTPS with no path. Settings editable in private; only explicitly approved public keys enter a snapshot. Publisher alone updates active_release_id. |
| publish_history | request_key uuid, previous_id → publish_history?, requested_by → admins?, created_at timestamptz = now(), stage text = 'requested', snapshot_path text?, snapshot_sha256 text?, source_commit text?, sites_status text = 'pending', pages_status text = 'pending', sites_ref text?, pages_ref text?, sites_verified_at timestamptz?, pages_verified_at timestamptz?, error_code text? | UNIQUE(request_key). Index (created_at DESC), (stage,created_at). Actor deletion SET NULL. stage in requested, validated, approved, deploying, partial, live, failed, superseded. Host states pending, running, verified, failed. Enforce valid transitions; approved requires immutable snapshot path/digest and source SHA, live requires both verifications. Only control functions write. No ordinary deletion; previous_id records version lineage. |
| audit_logs | actor_id → admins?, action text, entity_type text, entity_id uuid?, release_id → publish_history?, happened_at timestamptz = now(), request_id uuid | Actor deletion SET NULL; entity_id deliberately stores historical identity across table types. Index (entity_type,entity_id,happened_at), (request_id). Server-generated append-only events, no public state. Retention job alone may prune per approved policy. |
| enquiries | name text, reply_email text, message text, status text = 'new', received_at timestamptz = now(), closed_at timestamptz?, purge_at timestamptz = now()+interval '90 days' | Lengths name 1–100, email 3–254, message 1–3000 after trimming. Status in new, read, closed; closed_at required exactly when closed. purge_at after received_at. Index (status,received_at DESC), (purge_at). No public state or visitor FK. Intake inserts only; admin can read, close and delete; scheduled purge handles expiry. |

## Entity relationships

```mermaid
erDiagram
  PROJECTS ||--o| CASE_STUDIES : describes
  CASE_STUDIES ||--o{ PROJECT_MEDIA : orders
  MEDIA_ASSETS ||--o{ PROJECT_MEDIA : supplies
  MEDIA_ASSETS ||--o{ PROJECTS : covers
  MEDIA_ASSETS ||--o{ CERTIFICATES : illustrates
  MEDIA_ASSETS ||--o{ PROFILE : portraits
  MEDIA_ASSETS o|--o{ MEDIA_ASSETS : derives
  PROJECTS o|--o{ SKILLS : evidences
  ARTICLES o|--o{ CASE_STUDIES : annotates
  ARTICLES o|--o{ ACHIEVEMENTS : documents
  CERTIFICATES o|--o{ ACHIEVEMENTS : anchors
  AUTH_USERS ||--o| ADMINS : authorizes
  ADMINS o|--o{ PUBLISH_HISTORY : requests
  PUBLISH_HISTORY o|--o{ AUDIT_LOGS : correlates
  PUBLISH_HISTORY o|--o| SITE_SETTINGS : active
```

Qualifications, services and social links are independent ordered collections for this single portfolio. Enquiries are isolated from public content. No generic CMS graph or visitor identity table is needed.
