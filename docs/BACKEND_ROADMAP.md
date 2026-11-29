# Backend roadmap and decisions

B1 delivers design documents. Treat B2 as an isolated schema and policy rehearsal. Production access, deployment changes and frontend work require separate implementation scope.

| Step | Deliverable | Exit test |
|---|---|---|
| B2.1 Freeze contracts | Check the parent commit again; capture content, URL/DOM and media manifests. Resolve the decisions below. | Owner confirms stable IDs, template ownership, homepage pins and private-content boundaries. |
| B2.2 Model locally | Write reviewable migrations and synthetic fixtures for the [dictionary](DATABASE_SCHEMA.md) in a disposable local Supabase environment. Add constraints, indexes, transaction/revision handling and restricted grants before populating fixtures. | Schema applies from empty and repeats from a clean rebuild; conflicting IDs, stale revisions, invalid URLs, orphan links and unsupported media fail validation. |
| B2.3 Authorize | Implement explicit admin membership, MFA checks, private schemas, scoped routines, audit append path and role matrix. | Denial tests pass for anon, non-admin, disabled member and low-assurance sessions, including child/media lookups. |
| B2.4 Rehearse media and import | Validate storage rules with harmless fixture assets; run the [migration rehearsal](CONTENT_MIGRATION_PLAN.md) against an isolated copy. | Second import preserves UUIDs, count/order, badges, dimensions, responsive variants and relative paths. Private objects remain inaccessible. |
| B2.5 Prototype snapshot export | Produce deterministic local artifacts and protected preview for the same release input. Exercise stale approval, failed host, retry and rollback with simulated host adapters. | Same input yields identical public hashes. No private keys, records or preview URLs appear in output. Both static roots pass parity checks. |
| Later, separately approved | Connect a staging project, add private editorial UI, evaluate actual host adapters and operator recovery. Schedule enquiry intake separately after abuse and retention review. | Staging rehearsal and explicit owner review before enabling production writes or publishing. |

### Decisions for the owner

- **ChatGPT Sites automation.** Is there a supported unattended publishing identity for this specific project? The proven route is an authenticated operator using the Sites connector. Keep that handoff until a documented alternative can be tested. Decide who can approve a release and record both host receipts.
- **Failure policy.** Proposed default: retry the lagging host using the same immutable bundle; roll back the leading host if parity cannot be restored within an owner-defined window. Set the retention duration for rollback bundles and public media before enabling garbage collection.
- **Editorial ownership.** Keep internal article bodies and animation/branding templates in Git initially. Confirm whether a later editor needs structured article blocks. Decide when the separate certificate archive UI should ship; future additions must stay off the homepage by default.
- **Identity and data retention.** Confirm recovery operator, MFA enrollment, enquiry retention, audit-log retention and backup deletion expectations. Keep signup closed. No operational credentials are required for B1.
- **Delivery and integration.** Keep assets bundled on both hosts for offline-backend resilience and stable paths. Decide whether an anonymous content API has an actual consumer before exposing it. Confirm runner, preview access, GitHub protected-branch review and storage limits in staging.

The largest integration risks are accidentally committing private drafts to the GitHub Pages artifact, treating a public media URL as revocable, and letting a partial deployment advance the global release pointer. The release checklist in [Backend architecture](BACKEND_ARCHITECTURE.md) and denial tests in [Security](SECURITY.md) address these risks.
