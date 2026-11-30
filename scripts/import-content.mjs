import { readdirSync, readFileSync } from "node:fs";
import { join, parse as filename } from "node:path";
import { pathToFileURL } from "node:url";
import { load } from "cheerio";
import { imageSize } from "image-size";
import { id, root, read, hash, tables, local, transaction } from "./local.mjs";
import { parseContent } from "./source.mjs";
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
export function catalog() {
  const p = parseContent(),
    $ = load(read("index.html"));
  const rows = Object.fromEntries(tables.map((t) => [t, []]));
  function add(table, key, fields) {
    const row = { id: id(table, key), ...fields };
    if (table !== "site_settings") row.state = "published"; // reviewed release-zero content only
    rows[table].push(row);
    return row.id;
  }
  const asset = (path) => id("media_assets", path);
  const files = readdirSync(join(root, "assets")).sort(
    (a, b) =>
      Number(/-\d+\.webp$/.test(a)) - Number(/-\d+\.webp$/.test(b)) ||
      a.localeCompare(b, "en"),
  );
  for (const file of files) {
    const path = "assets/" + file,
      bytes = readFileSync(join(root, path)),
      ext = filename(file).ext;
    const dims = ext === ".mp4" ? {} : imageSize(bytes);
    add("media_assets", path, {
      asset_key: filename(file).name,
      version: 1,
      bucket: "repository",
      object_path: path,
      delivery_path: path,
      mime: {
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".mp4": "video/mp4",
      }[ext],
      bytes: bytes.length,
      sha256: hash(bytes),
      width: dims.width ?? null,
      height: dims.height ?? null,
      source_id: /-\d+\.webp$/.test(path)
        ? asset(path.replace(/-\d+\.webp$/, ".webp"))
        : null,
    });
  }
  const portrait = $(".about-portrait img"),
    quote = $(".about-section .portfolio-quote");
  add("profile", "owner", {
    name: p.name,
    intro: p.intro,
    bio: $(".about-copy .section-description")
      .map((_, e) => $(e).text().trim())
      .get(),
    availability: $(".hero-availability").text().trim(),
    portrait_id: asset(portrait.attr("src")),
    portrait_alt: portrait.attr("alt"),
    quote_text: quote.find("blockquote p").text().trim(),
    quote_author: quote.find("figcaption").text(),
    email: p.contact.email,
  });
  const articleByUrl = new Map();
  p.writing.forEach((a, position) => {
    const internal = a.url.startsWith("writing/"),
      key = internal ? a.url.split("/")[1] : "trailmind-build-writeup";
    articleByUrl.set(
      a.url,
      add("articles", key, {
        slug: key,
        title: a.title,
        article_date: a.date,
        summary: a.summary,
        link_label: a.linkLabel,
        position,
        kind: internal ? "internal" : "external",
        external_url: internal ? null : a.url,
        template_key: internal ? key : null,
      }),
    );
  });
  p.projects.forEach((a, position) => {
    const c = a.caseStudy,
      key = c?.slug ?? slug(a.title);
    const project_id = add("projects", key, {
      slug: key,
      title: a.title,
      category: a.category,
      featured: a.featured ?? !!c,
      position,
      cover_id: asset(a.image),
      cover_alt: a.imageAlt,
      summary: a.summary,
      description: a.description,
      live_url: a.url,
      repository_url: a.repository ?? null,
      status_label: a.status,
      role: a.role,
      project_date: a.date,
      date_label: a.dateLabel,
      stack: a.stack,
    });
    if (!c) return;
    const case_study_id = add("case_studies", key, {
      project_id,
      lead: c.lead,
      shipped: c.shipped,
      goal: c.goal,
      decision: c.decision,
      result: c.result,
      workflow: c.workflow,
      cover_caption: c.coverCaption,
      note_article_id: articleByUrl.get(c.noteUrl) ?? null,
      writeup_url: c.writeup ?? null,
    });
    c.media.forEach((m, position) =>
      add("project_media", key + "/" + m.image, {
        case_study_id,
        asset_id: asset(m.image),
        poster_id: null,
        kind: "image",
        alt: m.alt,
        caption: m.caption,
        position,
      }),
    );
    if (c.video)
      add("project_media", key + "/video", {
        case_study_id,
        asset_id: asset(c.video.source),
        poster_id: asset(c.video.poster),
        kind: "video",
        alt: null,
        caption: c.video.caption,
        position: c.media.length,
      });
  });
  p.certificates.forEach((a, position) => {
    const key = a.id ?? filename(a.image).name;
    add("certificates", key, {
      key,
      anchor: a.id ?? null,
      title: a.title,
      detail: a.detail,
      badge: a.badge ?? false,
      on_homepage: true,
      position,
      full_id: asset(a.image),
      preview_id: a.preview800 ? asset(a.preview800) : null,
      alt: a.imageAlt,
      verify_url: a.url ?? null,
      verify_label: a.urlLabel ?? null,
    });
  });
  p.qualifications.forEach((a, position) =>
    add("qualifications", "btech", { key: "btech", ...a, position }),
  );
  p.skills.forEach((a, position) => {
    const key = slug(a.evidence),
      internal = a.url.startsWith("work/");
    add("skills", key, {
      key,
      label: a.label,
      evidence: a.evidence,
      position,
      project_id: internal ? id("projects", a.url.split("/")[1]) : null,
      evidence_url: internal ? null : a.url,
    });
  });
  p.achievements.forEach((a, position) => {
    const key = slug(a.title),
      article_id = articleByUrl.get(a.url) ?? null,
      certificate_id = a.url.startsWith("#")
        ? id("certificates", a.url.slice(1))
        : null;
    add("achievements", key, {
      key,
      title: a.title,
      detail: a.detail,
      position,
      achieved_on: a.date ?? null,
      article_id,
      certificate_id,
      external_url: article_id || certificate_id ? null : a.url,
      link_label: a.linkLabel,
    });
  });
  $(".services-list li").each((position, e) => {
    const title = $(e).find("h3").text(),
      key = slug(title);
    add("services", key, {
      key,
      title,
      description: $(e).find("p").text(),
      position,
    });
  });
  const q = $(".services-contact .portfolio-quote"),
    citation = q.find("cite a");
  add("site_settings", "site", {
    canonical_base: "https://yohan21-arch.github.io/AmdYohan/",
    service_quote: q.find("blockquote p").text(),
    service_quote_author: q
      .find("figcaption")
      .clone()
      .children()
      .remove()
      .end()
      .text()
      .replace(/,\s*$/, "")
      .trim(),
    service_quote_source_title: citation.text(),
    service_quote_source_url: citation.attr("href"),
  });
  const links = [
    ["LinkedIn", "primary", "linkedin", p.contact.linkedin],
    ...p.contact.profiles.map((s) => [s.name, "tile", s.icon, s.url]),
    ["WhatsApp", "share", "whatsapp", p.contact.shareUrl],
    [
      "Freelancer",
      "freelance",
      null,
      $(".services-contact .button").attr("href"),
    ],
  ];
  links.forEach(([label, placement, icon_key, url], position) =>
    add("social_links", slug(label), {
      key: slug(label),
      label,
      placement,
      icon_key,
      url,
      position,
    }),
  );
  return rows;
}
export async function importContent(db) {
  const rows = catalog();
  await transaction(db, async () => {
    for (const table of tables)
      for (const row of rows[table]) {
        const keys = Object.keys(row),
          slots = keys.map((_, i) => "$" + (i + 1));
        const result = await db.query(
          "insert into private." +
            table +
            " (" +
            keys.join(",") +
            ") values (" +
            slots.join(",") +
            ") on conflict(id) do nothing returning id",
          Object.values(row),
        );
        if (result.rows.length === 0) {
          const matches = keys.map(
            (k, i) => k + " is not distinct from $" + (i + 1),
          );
          const existing = await db.query(
            "select id from private." +
              table +
              " where " +
              matches.join(" and "),
            Object.values(row),
          );
          if (!existing.rows.length)
            throw Error("Existing record differs: " + table + "/" + row.id);
        }
      }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await local(importContent);
