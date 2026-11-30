create schema private;
revoke all on schema private from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public;
create domain private.label as text check (length(trim(value))>0);
create domain private.slug as text check (value ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
create domain private.sort_index as integer check (value>=0);
create domain private.https_url as text check (value ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?([/?#][^[:space:]\\]*)?$');
create type private.content_state as enum ('draft','published','archived');

create table private.media_assets (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  asset_key private.slug not null, version int not null check(version > 0),
  bucket text not null check(bucket in ('portfolio-private','portfolio-public','repository')),
  object_path private.label not null check(object_path ~ '^[a-zA-Z0-9_-]+(/[a-zA-Z0-9_-]+)*\.[a-z0-9]+$'),
  delivery_path text not null check(delivery_path ~ '^assets/[a-z0-9-]+\.(svg|png|jpg|webp|mp4)$'),
  mime text not null check(mime in ('image/jpeg','image/webp','image/png','image/svg+xml','video/mp4')),
  bytes bigint not null check(bytes between 1 and case when mime='video/mp4' then 31457280 else 10485760 end),
  sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
  width int, height int, source_id uuid references private.media_assets,
  check ((width is null) = (height is null)),
  check (mime='video/mp4' or width is not null),
  check (width>0 and height>0 and width::bigint*height<=24000000),
  check (mime <> 'image/svg+xml' or bucket='repository'),
  check (source_id is distinct from id),
  unique(asset_key,version), unique(bucket,object_path)
);

create table private.profile (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  singleton boolean not null default true unique check(singleton),
  name private.label not null, intro private.label not null, bio text[] not null check(cardinality(bio)>0),
  availability private.label not null, portrait_id uuid not null references private.media_assets,
  portrait_alt private.label not null, quote_text private.label not null, quote_author private.label not null,
  email private.label not null check(email ~ '^[^ @]+@[^ @]+\.[^ @]+$')
);

create table private.projects (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  slug private.slug not null unique, title private.label not null,
  category text not null check(category in ('web-design','web-app','ai-tool','game')),
  featured boolean not null, position private.sort_index not null,
  cover_id uuid not null references private.media_assets, cover_alt private.label not null,
  summary private.label not null, description private.label not null, live_url private.https_url, repository_url private.https_url,
  status_label private.label not null, role private.label not null, project_date date not null,
  date_label private.label not null, stack text[] not null check(cardinality(stack)>0)
);
create index on private.projects(state,position,id);

create table private.articles (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  slug private.slug not null unique, title private.label not null, article_date date not null,
  summary private.label not null, link_label private.label not null, position private.sort_index not null,
  kind text not null check(kind in ('internal','external')), external_url private.https_url, template_key private.slug unique,
  check ((kind='internal')=(template_key is not null) and (kind='external')=(external_url is not null))
);
create index on private.articles(state,position,id);

create table private.case_studies (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  project_id uuid not null unique references private.projects,
  lead private.label not null, shipped private.label not null, goal private.label not null, decision private.label not null,
  result private.label not null, workflow text[], cover_caption private.label not null,
  note_article_id uuid references private.articles, writeup_url private.https_url
);

create table private.project_media (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  case_study_id uuid not null references private.case_studies, asset_id uuid not null references private.media_assets,
  poster_id uuid references private.media_assets, kind text not null check(kind in ('image','video')),
  alt private.label, caption private.label not null, position private.sort_index not null,
  check(kind='video' or (alt is not null and poster_id is null)), unique(case_study_id,position)
);

create table private.certificates (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  key private.slug not null unique, anchor private.slug unique, title private.label not null, detail private.label not null,
  badge boolean not null default false, on_homepage boolean not null default false, position private.sort_index not null,
  full_id uuid not null references private.media_assets, preview_id uuid references private.media_assets, alt private.label not null,
  verify_url private.https_url, verify_label private.label, check(verify_label is null or verify_url is not null)
);
create index on private.certificates(state,position,id);

create table private.qualifications (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  key private.slug not null unique, title private.label not null, detail private.label not null, position private.sort_index not null
);
create index on private.qualifications(state,position,id);

create table private.skills (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  key private.slug not null unique, label private.label not null, evidence private.label not null,
  project_id uuid references private.projects, evidence_url private.https_url, position private.sort_index not null,
  check(num_nonnulls(project_id,evidence_url)=1)
);
create index on private.skills(state,position,id);

create table private.achievements (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  key private.slug not null unique, title private.label not null, detail private.label not null, achieved_on date,
  certificate_id uuid references private.certificates, article_id uuid references private.articles,
  external_url private.https_url, link_label private.label, position private.sort_index not null,
  check(num_nonnulls(certificate_id,article_id,external_url)=case when link_label is null then 0 else 1 end)
);
create index on private.achievements(state,position,id);

create table private.services (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  key private.slug not null unique, title private.label not null, description private.label not null, position private.sort_index not null
);
create index on private.services(state,position,id);

create table private.social_links (
  id uuid primary key default gen_random_uuid(),
  state private.content_state not null default 'draft',
  updated_at timestamptz not null default now(),
  key private.slug not null unique, label private.label not null, placement text not null check(placement in ('primary','tile','share','freelance')),
  icon_key text check(icon_key in ('instagram','github','whatsapp','linkedin')), url private.https_url not null, position private.sort_index not null
);
create index on private.social_links(state,position,id);

create unique index on private.project_media(case_study_id) where kind='video';
create index on private.projects(category,position);
create index on private.certificates(on_homepage,position);
create table private.admins (
  id uuid primary key references auth.users on delete cascade,
  enabled boolean not null default true, created_at timestamptz not null default now()
);
create table private.publish_history (
  id uuid primary key default gen_random_uuid(), request_key uuid not null unique,
  previous_id uuid references private.publish_history, requested_by uuid references private.admins on delete set null,
  created_at timestamptz not null default now(), snapshot_sha256 text not null check(snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  source_commit text not null check(source_commit ~ '^[0-9a-f]{40}$'),
  pages_ref private.label, verified_at timestamptz,
  stage text not null default 'approved' check(stage in ('approved','failed','verified')),
  check((stage='verified')=(verified_at is not null)), check(stage<>'verified' or pages_ref is not null)
);
create index on private.publish_history(stage,created_at);
create table private.site_settings (
  id uuid primary key default gen_random_uuid(), singleton boolean not null default true unique check(singleton),
  canonical_base text not null check(canonical_base='https://yohan21-arch.github.io/AmdYohan/'),
  service_quote private.label not null, service_quote_author private.label not null,
  service_quote_source_title private.label not null, service_quote_source_url private.https_url not null,
  active_release_id uuid references private.publish_history, updated_at timestamptz not null default now()
);
create table private.audit_logs (
  id uuid primary key default gen_random_uuid(), actor_id uuid references private.admins on delete set null,
  action private.label not null, entity_type private.label not null, entity_id uuid,
  release_id uuid references private.publish_history, happened_at timestamptz not null default now(), request_id uuid not null default gen_random_uuid()
);
create index on private.audit_logs(entity_type,entity_id,happened_at);
create index on private.audit_logs(request_id);
create table private.enquiries (
  id uuid primary key default gen_random_uuid(), name private.label not null check(length(name)<=100),
  reply_email text not null check(length(reply_email)<=254 and reply_email ~ '^[^ @]+@[^ @]+\.[^ @]+$'),
  message private.label not null check(length(message)<=3000),
  status text not null default 'new' check(status in ('new','read','closed')),
  received_at timestamptz not null default now(), closed_at timestamptz, purge_at timestamptz not null default now()+interval '90 days',
  check((status='closed')=(closed_at is not null)), check(purge_at>received_at)
);
create index on private.enquiries(status,received_at);
create index on private.enquiries(purge_at);
create index on private.media_assets(source_id);
create index on private.profile(portrait_id);
create index on private.projects(cover_id);
create index on private.case_studies(note_article_id);
create index on private.project_media(case_study_id);
create index on private.project_media(asset_id);
create index on private.project_media(poster_id);
create index on private.certificates(full_id);
create index on private.certificates(preview_id);
create index on private.skills(project_id);
create index on private.achievements(certificate_id);
create index on private.achievements(article_id);
create index on private.publish_history(previous_id);
create index on private.publish_history(requested_by);
create index on private.site_settings(active_release_id);
create index on private.audit_logs(actor_id);
create index on private.audit_logs(release_id);
