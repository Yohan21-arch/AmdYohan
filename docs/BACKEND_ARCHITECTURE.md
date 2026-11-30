# GitHub Pages portfolio backend

Public destination and future canonical base: https://yohan21-arch.github.io/AmdYohan/. The deployed frontend is static. PostgreSQL, Auth and Storage support future private editing and build operations. Visitors need no database connection. B2-A is an isolated implementation rehearsal; it ships no release to the site.

```mermaid
flowchart LR
  Owner --> Auth[Invite-only Auth and MFA]
  Auth --> Catalog[Private PostgreSQL catalog]
  Upload[Private upload quarantine] --> Validator[Future byte validator]
  Validator --> Media[Immutable approved media]
  Catalog --> Export[Local snapshot builder]
  Media --> Export
  Export --> Preview[Private preview and digest]
  Preview --> Approve[Explicit owner approval]
  Approve --> Review[Future reviewed GitHub change]
  Review --> Pages[GitHub Pages]
  Pages --> Verify[Verify artifact digest and routes]
  Verify --> Ledger[Release history and active pointer]
```

The import reads approved Git data, parses the literal content without evaluating it, and extracts structured fields from the HTML. The exporter reads a consistent published selection, checks relational dependencies and asset bytes, then packages an isolated directory. Current article bodies and interaction templates remain owned by Git. The case generator runs only on trusted templates and serializer-generated data. See [migration contract](CONTENT_MIGRATION_PLAN.md).

Approval binds an immutable artifact digest, source commit and expected previous release. A narrowly privileged verifier records a Pages receipt and advances the pointer atomically. An outdated base or digest fails verification. Simulated rollback creates a fresh approval referencing a retained earlier artifact. A production runner must actually fetch and verify deployed bytes before invoking verification. Review stale approvals, failures and uncertain receipts before retrying. Back up release bundles by digest independently of database pointers, never delete retained dependencies.

### B3 publishing gate

The current workflow uploads the repository root on main pushes or manual dispatch. Before any backend work is merged into main, separately authorize and validate a workflow that builds into a fresh directory and uploads only the approved public manifest: five HTML routes, required JS/CSS, referenced public assets and sitemap. Compare exact paths and digests; reject extra files, symbolic links, path traversal, dotfiles and missing dependencies. Restrict build inputs to reviewed public data and templates. Keep private snapshots, dumps, configuration, logs, fixtures, local tools, node_modules and environment files outside both the public repository and the Pages artifact. Never copy an entire checkout into the artifact.

In B3 change canonical links, sitemap URLs, Open Graph URLs/images, generator base and WhatsApp share target together, preserving /AmdYohan/ and the existing routes. Recheck all relative resources, navigation and social previews on the Pages URL. B2-A preserves the baseline frontend files and their metadata. The five existing homepage credentials remain pinned; the archive interface requires separate owner approval.
