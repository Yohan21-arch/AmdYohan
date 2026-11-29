# Portfolio backend architecture

**Design decision.** Keep content management off the visitor request path. Supabase will hold editorial records, private assets, admin identities and release history. Both hosts will serve the same versioned public files without database requests, login, or a working backend. The baseline is GitHub commit `70c8a68` and the matching ChatGPT Sites version 35.

```mermaid
flowchart LR
  A[Owner] --> D[Future private dashboard]
  D --> AU[Supabase Auth and MFA]
  D --> E[Scoped editorial operations]
  E --> DB[(PostgreSQL with grants and RLS)]
  E --> P[Private Storage]
  DB --> B[Trusted snapshot builder]
  P --> B
  B --> V[Private preview and validation]
  V --> Q[Owner approves exact digest]
  Q --> R[Immutable release bundle]
  R --> M[Approved public media]
  R --> G[GitHub main and Pages workflow]
  R --> S[Operator via existing Sites connector]
  G --> U[Visitors]
  S --> U
  G --> L[Per-host verification ledger]
  S --> L
  L --> DB
```

### Components and ownership

- A future private dashboard obtains an Auth session. Narrow operations enforce membership and assurance level in the database; the dashboard controls presentation only.
- Use PostgreSQL for content relationships, validation and atomic release capture. Use Edge Functions for operations requiring a server identity, such as upload validation, future enquiry intake and a bounded publish request. Long-running builds and deployment polling belong to a trusted runner. No host credentials in a snapshot.
- Use the existing HTML, CSS, JS, case generator, article template and asset names. A deterministic adapter projects database rows into today's `portfolioContent` shape and updates approved template fields with contextual escaping. The release also carries a manifest, source revision and hashes. See [migration contract](CONTENT_MIGRATION_PLAN.md).
- Keep drafts, preview artifacts and historical release bundles private. If a future consumer needs anonymous API reads, expose only a validated projection of the active immutable public snapshot. Default to zero anonymous database grants for the static site. [Database design](DATABASE_SCHEMA.md) and [security boundaries](SECURITY.md).

### Publication protocol

1. Capture a consistent catalog view in a single repeatable-read transaction. Apply the editor's explicit change set to the previous approved manifest. Use a unique request ID, expected base release and a release lock. Reject stale bases; disallow overlapping promotions. Record selected revisions and immutable asset hashes.
2. Validate every effective row, parent, media dependency, URL, anchor, sort order, date and render contract. Render all five existing routes, the project no-script fallback and sitemap. Build once into an isolated directory; smoke-test the root URL and the GitHub repository subpath. Output no draft data, operator metadata, credentials or private URLs.
3. Preview the exact candidate behind authenticated access, using short-lived private media delivery. Present the content/route diff, byte hashes and host destinations. Require explicit admin approval tied to that digest. Expiry or a changed source/template/asset requires a new candidate.
4. Promote approved media into immutable public paths and package local copies with the release. Submit host-specific packaging from the same manifest. Record deployment IDs, commit SHA, artifact digest, attempt results and timestamps. Retry a failed host against the same approved bytes.
5. Fetch representative pages and verify every manifest asset digest on both hosts; tolerate only documented host HTML injection when comparing rendered pages. Advance the active pointer by compare-and-swap only after both verifications. During a partial deployment report the actual host versions; there is no atomic transaction spanning the two hosts.
6. Roll back by approving an earlier retained bundle as a new release. Restore its exact routes and media, redeploy, and verify both hosts. Use a forward Git commit that restores the approved generated files while retaining unrelated work. A database pointer alone cannot roll back static hosting.

### What publishing actually supports

| Host | Verified mechanism | Integration boundary |
|---|---|---|
| GitHub Pages | Repository `.github/workflows/static.yml` runs on pushes to main or manual dispatch. Separate jobs upload `github-pages` from the repository root and deploy using the github-pages environment. | Prefer a generated-file PR against current main. Revalidate on concurrent frontend changes. The workflow uploads the root, so private drafts, backups, logs and secrets must never be committed there. |
| ChatGPT Sites | The existing project has a separate Git source, `.openai/hosting.json` and static output in `dist/`. The established authenticated Sites connector opens/pushes the source, saves an archive-backed version and deploys that version. | A GitHub push does not publish Sites. An operator using the supported connector is the initial deployment adapter. No evidence establishes a supported unattended Sites deployment credential or webhook for Supabase. Record the returned version and deployment reference. |

**Partial-failure rule.** A host can briefly serve an approved version ahead of its peer. Freeze subsequent releases until retry or rollback reconciles both. If GitHub or Sites has diverged since capture, stop before overwriting files and rebuild from the reviewed source. Keep at least the current and last known-good bundles and all their dependencies through the rollback window. [B2 decisions and acceptance gates](BACKEND_ROADMAP.md).
