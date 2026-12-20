import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
  existsSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { load } from "cheerio";
import { root, read, hash, tables, local, transaction } from "./local.mjs";
const present = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));
const list = (rows, fn) => rows.map((r) => present(fn(r)));
export function safeURL(value) {
  if (!value) return value;
  if (/[\u0000-\u0020\\]/.test(value)) throw Error("Invalid URL characters");
  if (value.startsWith("#") && /^#[a-z0-9-]+$/.test(value)) return value;
  if (/^(work|writing)\/[a-z0-9-]+\/index\.html$/.test(value)) return value;
  const u = new URL(value);
  if (u.protocol !== "https:" || u.username || u.password)
    throw Error("Unsafe URL");
  return value;
}
export const serialize = (data) =>
  JSON.stringify(data, null, 2).replace(
    /[<>&\u2028\u2029]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
export async function exportContent(db, { draftIds = {} } = {}) {
  for (const [table, ids] of Object.entries(draftIds)) {
    if (!tables.includes(table) || table === 'site_settings' || !Array.isArray(ids) ||
      ids.some(id => !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))) throw Error('Invalid draft selection');
  }
  const r = await transaction(db, async () => {
    const data = {};
    for (const t of tables)
      data[t] = (
        await db.query(
          "select * from private." +
            t +
            (t === "site_settings" ? "" : " where state='published' or (state='draft' and id=any($1::uuid[]))") +
            " order by id", t === "site_settings" ? [] : [draftIds[t] ?? []],
        )
      ).rows.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    for (const [table, ids] of Object.entries(draftIds))
      for (const id of ids) if (!data[table].some(r=>r.id===id && r.state==='draft')) throw Error('Missing selected draft');
    return data;
  });
  return renderExport(r);
}
export function renderExport(r, workDir = join(root, ".local")) {
  function requireRow(table, id) {
    const value = r[table].find((v) => v.id === id);
    if (!value) throw Error("Missing published " + table + " dependency");
    return value;
  }
  const media = (id) => requireRow("media_assets", id);
  const articleURL = (a) =>
    safeURL(a.external_url ?? "writing/" + a.slug + "/index.html");
  const date = (d) =>
    d instanceof Date
      ? d.toLocaleDateString("en-CA", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        })
      : d;
  const profile = r.profile[0],
    settings = r.site_settings[0];
  if (!profile || !settings) throw Error("Incomplete singleton");
  for (const asset of r.media_assets) {
    if (!/^assets\/[a-z0-9-]+\.(webp|svg|png|mp4)$/.test(asset.delivery_path)) throw Error("Unreviewed delivery path");
    if (asset.bucket === "portfolio-private")
      throw Error("Private media in release");
    if (asset.source_id) media(asset.source_id);
    if (hash(readFileSync(join(root, asset.delivery_path))) !== asset.sha256)
      throw Error("Media byte mismatch");
  }
  if (
    new Set(r.media_assets.map((a) => a.delivery_path)).size !==
    r.media_assets.length
  )
    throw Error("Duplicate output asset");
  for (const c of r.case_studies) requireRow("projects", c.project_id);
  for (const m of r.project_media) requireRow("case_studies", m.case_study_id);
  for (const [name, collection] of Object.entries(r)) {
    const positions = new Set();
    for (const item of collection.filter((x) => x.position !== undefined)) {
      const slot = (item.case_study_id ?? "") + "/" + item.position;
      if (positions.has(slot)) throw Error("Duplicate position in " + name);
      positions.add(slot);
    }
  }
  const projects = r.projects.map((p) => {
    const c = r.case_studies.find((x) => x.project_id === p.id);
    let study;
    if (c) {
      const gallery = r.project_media.filter((m) => m.case_study_id === c.id);
      study = present({
        slug: p.slug,
        lead: c.lead,
        shipped: c.shipped,
        goal: c.goal,
        decision: c.decision,
        result: c.result,
        workflow: c.workflow,
        coverCaption: c.cover_caption,
        noteUrl: c.note_article_id
          ? articleURL(requireRow("articles", c.note_article_id))
          : null,
        writeup: safeURL(c.writeup_url),
        media: gallery
          .filter((m) => m.kind === "image")
          .map((m) => {
            const a = media(m.asset_id);
            if (!a.mime.startsWith("image/"))
              throw Error("Invalid gallery image");
            return present({
              image: a.delivery_path,
              alt: m.alt,
              caption: m.caption,
              width: a.width === 1000 && a.height === 676 ? null : a.width,
              height: a.width === 1000 && a.height === 676 ? null : a.height,
            });
          }),
      });
      const v = gallery.find((m) => m.kind === "video");
      if (v) {
        if (
          media(v.asset_id).mime !== "video/mp4" ||
          !media(v.poster_id).mime.startsWith("image/")
        )
          throw Error("Invalid video");
        study.video = {
          source: media(v.asset_id).delivery_path,
          poster: media(v.poster_id).delivery_path,
          caption: v.caption,
        };
      }
    }
    return present({
      title: p.title,
      category: p.category,
      featured: p.featured,
      image: media(p.cover_id).delivery_path,
      imageAlt: p.cover_alt,
      summary: p.summary,
      description: p.description,
      url: safeURL(p.live_url),
      repository: safeURL(p.repository_url),
      status: p.status_label,
      role: p.role,
      date: date(p.project_date),
      dateLabel: p.date_label,
      stack: p.stack,
      caseStudy: study,
    });
  });
  const certificates = list(
    r.certificates.filter((c) => c.on_homepage),
    (c) => {
      const a = media(c.full_id),
        v = c.preview_id ? media(c.preview_id) : null;
      if (
        !a.mime.startsWith("image/") ||
        (v && (v.source_id !== a.id || v.width !== 800))
      )
        throw Error("Invalid credential media");
      return {
        id: c.anchor,
        title: c.title,
        detail: c.detail,
        badge: c.badge || null,
        image: a.delivery_path,
        preview800: v?.delivery_path,
        imageAlt: c.alt,
        imageWidth: a.width,
        imageHeight: a.height,
        url: safeURL(c.verify_url),
        urlLabel: c.verify_label,
      };
    },
  );
  const link = (placement) => {
    const links = r.social_links.filter((s) => s.placement === placement);
    if (links.length !== 1) throw Error("Expected one published " + placement + " link");
    return safeURL(links[0].url);
  };
  const data = {
    name: profile.name,
    intro: profile.intro,
    qualifications: list(r.qualifications, (q) => ({
      title: q.title,
      detail: q.detail,
    })),
    skills: list(r.skills, (s) => {
      let url = s.evidence_url;
      if (s.project_id) {
        const p = requireRow("projects", s.project_id);
        if (!r.case_studies.some((c) => c.project_id === p.id))
          throw Error("Unpublished skill case");
        url = "work/" + p.slug + "/index.html";
      }
      return { label: s.label, evidence: s.evidence, url: safeURL(url) };
    }),
    projects,
    certificates,
    achievements: list(r.achievements, (a) => {
      let url = a.external_url;
      if (a.article_id) url = articleURL(requireRow("articles", a.article_id));
      if (a.certificate_id) {
        const c = requireRow("certificates", a.certificate_id);
        if (!c.anchor || !c.on_homepage)
          throw Error("Unavailable credential anchor");
        url = "#" + c.anchor;
      }
      return {
        title: a.title,
        detail: a.detail,
        date: date(a.achieved_on),
        url: safeURL(url),
        linkLabel: a.link_label,
      };
    }),
    writing: list(r.articles, (a) => ({
      title: a.title,
      date: date(a.article_date),
      summary: a.summary,
      url: articleURL(a),
      linkLabel: a.link_label,
    })),
    contact: {
      email: profile.email,
      linkedin: link("primary"),
      shareUrl: link("share"),
      profiles: list(
        r.social_links.filter((s) => s.placement === "tile"),
        (s) => ({ name: s.label, url: safeURL(s.url), icon: s.icon_key }),
      ),
    },
  };
  // Use a new directory on every build. Keep the trusted templates and all
  // generated output outside the Pages artifact until a future reviewed release.
  mkdirSync(workDir, { recursive: true });
  const out = mkdtempSync(join(workDir, "export-"));
  for (const f of [
    "index.html",
    "style.css",
    "project-motion.css",
    "welcome.css",
    "portfolio.js",
    "hero-card.js",
    "project-motion.js",
    "sitemap.xml",
  ])
    copyFileSync(join(root, f), join(out, f));
  for (const a of r.media_assets) {
    mkdirSync(dirname(join(out, a.delivery_path)), { recursive: true });
    copyFileSync(join(root, a.delivery_path), join(out, a.delivery_path));
  }
  for (const a of r.articles.filter((v) => v.kind === "internal")) {
    if (a.template_key !== a.slug || a.slug !== "oxygen-salon-booking")
      throw Error("Unknown article template");
    const dest = articleURL(a);
    mkdirSync(dirname(join(out, dest)), { recursive: true });
    copyFileSync(join(root, dest), join(out, dest));
  }
  const $ = load(read("index.html"));
  const paragraphs = $(".about-copy .section-description");
  if (paragraphs.length !== profile.bio.length)
    throw Error("Biography template mismatch");
  paragraphs.each((i, e) => $(e).text(profile.bio[i]));
  $(".about-section blockquote p").text(profile.quote_text);
  $(".about-section figcaption").text(profile.quote_author);
  const portrait = media(profile.portrait_id),
    small = r.media_assets.find(
      (a) => a.source_id === portrait.id && a.width === 720,
    );
  $(".about-portrait img").attr({
    src: portrait.delivery_path,
    alt: profile.portrait_alt,
    width: String(portrait.width),
    height: String(portrait.height),
    srcset: [
      small && small.delivery_path + " 720w",
      portrait.delivery_path + " " + portrait.width + "w",
    ]
      .filter(Boolean)
      .join(", "),
  });
  $(".hero-availability")
    .contents()
    .filter((_, e) => e.type === "text")
    .remove();
  $(".hero-availability").append(
    $("<span>").text(profile.availability).contents(),
  );
  const services = $(".services-list li");
  if (services.length !== r.services.length)
    throw Error("Services template mismatch");
  services.each((i, e) => {
    $(e).find("h3").text(r.services[i].title);
    $(e).find("p").text(r.services[i].description);
  });
  $(".services-contact blockquote p").text(settings.service_quote);
  $(".services-contact blockquote").attr(
    "cite",
    safeURL(settings.service_quote_source_url),
  );
  $(".services-contact cite a")
    .text(settings.service_quote_source_title)
    .attr("href", safeURL(settings.service_quote_source_url));
  const caption = $(".services-contact figcaption"),
    cite = caption.find("cite").clone();
  caption.text(settings.service_quote_author + ", ").append(cite);
  $(".services-contact .button").attr("href", link("freelance"));
  writeFileSync(join(out, "index.html"), $.html());
  const formatter =
    " = new Intl.DateTimeFormat('en-US', {dateStyle:'medium',timeZone:'UTC'});\nfunction formatPortfolioDate(date){return portfolioDateFormatter.format(new Date(date))}\n";
  writeFileSync(
    join(out, "content.js"),
    "const portfolioContent = " +
      serialize(data) +
      ";\nconst portfolioDateFormatter" +
      formatter,
  );
  execFileSync(process.execPath, [join(root, "build-case-studies.cjs"), out], {
    stdio: "pipe",
  });
  // Validate local image, script, video, stylesheet and internal navigation targets.
  const pages = [
    "index.html",
    ...r.case_studies.map(
      (c) =>
        "work/" + requireRow("projects", c.project_id).slug + "/index.html",
    ),
    ...r.articles.filter((a) => a.kind === "internal").map(articleURL),
  ];
  for (const page of pages) {
    const doc = load(readFileSync(join(out, page), "utf8"));
    for (const el of doc("[src],[href],[poster]").toArray())
      for (const k of ["src", "href", "poster"]) {
        const target = doc(el).attr(k);
        if (
          !target ||
          target.startsWith("#") ||
          /^(https:|mailto:|data:)/.test(target)
        )
          continue;
        if (!existsSync(join(out, dirname(page), target.split("#")[0])))
          throw Error("Missing local target " + target + " on " + page);
      }
  }
  return { data, out, pages };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log((await local(exportContent)).out);
