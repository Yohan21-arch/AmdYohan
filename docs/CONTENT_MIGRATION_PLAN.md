# Existing content and migration contract

Reference: repository main at `70c8a68`. The public contract includes the HTML rendered from the records as well as the records themselves. The initial import must reproduce the approved portfolio; later certificates default to the archive collection, with the existing five pinned to the homepage.

| Source and records | Fields and rendering dependencies |
|---|---|
| content.js profile; index.html identity | name and intro populate data-name/data-intro. Preserve the availability badge, two biography paragraphs, portrait and responsive candidate, full Einstein quotation and attribution. The code-card art, greeting, navigation labels, motion controls and welcome sequence stay template-owned. |
| qualifications (1), skills (3) | Qualification title and detail are displayed verbatim; skills use label, evidence and URL. Two links target local cases; Briefcraft links externally. Preserve list order. |
| projects (6) | title, category, image, imageAlt, summary, description, url, optional repository, status, role, date, dateLabel, ordered stack, optional featured and caseStudy. portfolio.js clones two templates, populates detail dialogs for projects without cases, hides unavailable links and applies category filters. Game actions use distinct copy. Preserve relative links and featured-vs-other placement. |
| caseStudy (3) | slug, lead, shipped, goal, decision, result, ordered workflow, coverCaption, ordered media with image/alt/caption and optional dimensions, optional noteUrl, writeup and video source/poster/caption. Generator reads content.js, emits the work no-script fallback and work/{slug}/index.html; the next-case link cycles through cases in source order and wraps from Trailmind to Oxygen Salon. |
| certificates (5) | title, detail, optional id, badge, image, preview800, imageAlt, imageWidth, imageHeight, optional url and urlLabel. portfolio.js uses original images as full-size links and responsive previews where available. DOM IDs are optional and can be achievement targets. |
| achievements (5) | title, detail, optional date, url and linkLabel. Two badge entries intentionally lack dates. Links target the Oxygen article, Coursera, DEV and two local badge anchors. |
| writing list (2); internal article (1) | title, date, summary, url, linkLabel. Internal oxygen-salon-booking HTML includes a separate lead, timed header, paragraphs with inline emphasis, an h2, figure with alt/dimensions/caption, case link and live-demo link. Preserve body markup as a reviewed template. External Trailmind article remains an outbound link. |
| services (5) in index.html | Ordered title/description pairs: Copywriting, Web development, Video editing, Photo editing, Article writing. Preserve section background, Aristotle quotation, source title/link, and Freelancer CTA. |
| contact | email, linkedin, ordered profiles (GitHub, Instagram), shareUrl. WhatsApp shares the site URL; it is not a phone-number enquiry channel. Keep Copy Email, mailto, social icons, labels, UI feedback and current destinations. |
| media and metadata | 30 assets: project covers/screenshots, MP4 and poster, portrait plus 720px version, five credentials and three 800px previews, three preprocessed welcome images, services artwork, developer preview, brand and cursor. Inventory actual filenames, intrinsic dimensions, served dimensions, MIME, bytes and SHA-256 before import. Keep the logo, cursor, welcome artwork sequence, design assets, canonical template and motion CSS/JS under version control. |

### Stable identifiers and placement

Project source order is Oxygen Salon, After Hours Boxing Club, Bhraman, Trailmind, Briefcraft, Mirage. Map case slugs exactly to oxygen-salon, bhraman and trailmind. Proposed internal keys for the remaining three are after-hours-boxing-club, briefcraft and mirage; they do not create new public routes. Featured currently resolves as `project.featured ?? Boolean(project.caseStudy)`: Oxygen Salon and Bhraman are selected; Trailmind explicitly belongs in more work. Filter keys are web-design, game, web-app and ai-tool. Preserve `#project-{caseSlug}` for Back links, transition pairing and focus restoration.

| Homepage certificate in order | Existing DOM anchor | Original pixel dimensions | Smaller candidate |
|---|---|---:|---|
| Microsoft Certified: Azure Fundamentals | microsoft-azure-fundamentals | 2200 × 1700 | 800w |
| Salesforce AI and Data Cloud Master | absent | 2047 × 1447 | 800w |
| How to Write and Publish a Scientific Paper | absent | 2200 × 1700 | 800w |
| Bonus holographic sticker | hacktoberfest-holographic-sticker | 1080 × 1080 | original |
| IRL sticker pack | hacktoberfest-sticker-pack | 1080 × 1080 | original |

### Rehearsal and parity gates

1. Export a read-only baseline manifest from the pinned commit. Record routes, selectors, nav anchors, IDs, filter counts, asset hashes, image candidates, document order and visible text. Distinguish stored image dimensions from CSS crop and generator defaults (1000 × 676; Bhraman gallery overrides to 1000 × 563).
2. Create a reviewed mapping file from source keys or array positions to stable internal keys and UUIDs. Seed in dependency order: media and variants, profile/projects/articles, cases and gallery, evidence and badge links, remaining ordered collections. Upsert by stable keys in a transaction; repeat the dry run and prove counts and IDs match. Preserve punctuation, optional missing values, original strings and date-only semantics. Never infer dates for undated badges.
3. Package a preview from the import using exact legacy property names. Map date labels separately from dates, homepage eligibility separately from order, and original/preview URLs separately. Preserve the standalone article, case templates, `id`/class hooks and link behavior. Emit data from serialized validated values; never evaluate author-supplied JavaScript. Use proper escaping for each HTML, URL or JS context.
4. Compare the manifest and rendered pages under the GitHub Pages /AmdYohan/ prefix. Test homepage, all three case pages and writing route, every asset/anchor, case Back/Forward, filters, keyboard, disabled JS fallback, reduced motion, Pause Motion, welcome order/timing, 14-second orbit and one-time reveals. Require no unexplained DOM, content, layout or screenshot differences.
5. Keep existing static output available as the release-zero rollback bundle. Cut over only after a reviewed dry run, repeatable build, private preview, successful restore rehearsal and separate publication approval. Defer any archive UI or additional certificates to an explicitly scoped frontend task.
