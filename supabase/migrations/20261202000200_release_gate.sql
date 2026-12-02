-- Apply in a separately approved window. The CI reader sees one boolean.
do $$
begin
  if not exists(select from pg_roles where rolname='portfolio_release_reader') then
    create role portfolio_release_reader nologin;
  elsif exists(select from pg_roles where rolname='portfolio_release_reader' and
    (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
    or exists(select from pg_auth_members where member='portfolio_release_reader'::regrole) then
    raise exception 'Unexpected release reader privileges';
  end if;
end $$;
grant usage on schema private to portfolio_release_reader;
create function private.release_ready(request uuid, digest text, source_sha text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select from private.publish_history h
    join private.admins a on a.id=h.requested_by and a.enabled
    cross join private.site_settings s
    where h.id=request and h.stage='approved' and h.snapshot_sha256=digest
      and h.source_commit=source_sha and h.previous_id is not distinct from s.active_release_id
  )
$$;
revoke all on function private.release_ready(uuid,text,text) from public,anon,authenticated;
grant execute on function private.release_ready(uuid,text,text) to portfolio_release_reader;

-- This wrapper preserves auth.uid(), auth.jwt() and the B2 membership/AAL2 check.
create function public.approve_portfolio_release(request uuid, base uuid, digest text, source_sha text)
returns uuid language sql security invoker set search_path='' as $$
  select private.approve_release(request,base,digest,source_sha)
$$;
revoke all on function public.approve_portfolio_release(uuid,uuid,text,text) from public,anon;
grant execute on function public.approve_portfolio_release(uuid,uuid,text,text) to authenticated;

-- This role is for the private preview workstation, never the public build.
do $$
declare t text;
begin
  if not exists(select from pg_roles where rolname='portfolio_preview_reader') then
    create role portfolio_preview_reader nologin;
  elsif exists(select from pg_roles where rolname='portfolio_preview_reader' and
    (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
    or exists(select from pg_auth_members where member='portfolio_preview_reader'::regrole) then
    raise exception 'Unexpected preview reader privileges';
  end if;
  grant usage on schema private to portfolio_preview_reader;
  foreach t in array array['profile','projects','case_studies','project_media','certificates',
    'qualifications','skills','achievements','articles','services','social_links','media_assets','site_settings']
  loop
    execute format('grant select on private.%I to portfolio_preview_reader',t);
    execute format('create policy preview_read on private.%I for select to portfolio_preview_reader using (true)',t);
  end loop;
end $$;
