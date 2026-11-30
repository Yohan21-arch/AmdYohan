-- auth.uid() and auth.jwt() read claims authenticated by the gateway.
create function private.is_admin() returns boolean language sql stable security definer
set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal'='aal2',false)
    and exists(select 1 from private.admins where id=auth.uid() and enabled)
$$;
revoke all on function private.is_admin() from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.is_admin() to authenticated;

create function private.mark_updated() returns trigger language plpgsql
set search_path='' as $$ begin
  new.updated_at=clock_timestamp();
  return new;
end $$;

create function private.log_edit() returns trigger language plpgsql security definer
set search_path='' as $$ begin
  insert into private.audit_logs(actor_id,action,entity_type,entity_id)
  values ((select id from private.admins where id=auth.uid()),tg_op,tg_table_name,new.id);
  return new;
end $$;
-- Physical removal is deliberately unavailable for editorial records.
-- Retained snapshots can reference earlier versions even after archival.
create function private.reject_removal() returns trigger language plpgsql
set search_path='' as $$ begin
  raise exception 'Use archival; release retention protects this record' using errcode='23514';
end $$;
do $$
declare item record; writable text;
begin
  for item in select tablename from pg_tables where schemaname='private' loop
    execute format('alter table private.%I enable row level security', item.tablename);
    execute format('revoke all on private.%I from public, anon, authenticated',item.tablename);
    if item.tablename in ('admins','publish_history','audit_logs','enquiries','site_settings') then
      continue;
    end if;
    execute format('create trigger touch before update on private.%I for each row execute function private.mark_updated()',item.tablename);
    execute format('create trigger retain before delete on private.%I for each row execute function private.reject_removal()',item.tablename);
    execute format('create trigger audit after insert or update on private.%I for each row execute function private.log_edit()',item.tablename);
    execute format('grant select on private.%I to authenticated',item.tablename);
    execute format('create policy admin_read on private.%I for select to authenticated using ((select private.is_admin()))',item.tablename);
    if item.tablename='media_assets' then continue; end if;
    select string_agg(quote_ident(column_name),', ' order by ordinal_position) into writable
      from information_schema.columns where table_schema='private' and table_name=item.tablename
      and column_name not in ('id','state','updated_at','on_homepage');
    execute format('grant insert (%s) on private.%I to authenticated',writable,item.tablename);
    select string_agg(quote_ident(column_name),', ' order by ordinal_position) into writable
      from information_schema.columns where table_schema='private' and table_name=item.tablename
      and column_name not in ('id','state','updated_at','key','slug','anchor','singleton','on_homepage');
    execute format('grant update (%s) on private.%I to authenticated',writable,item.tablename);
    execute format('create policy admin_insert on private.%I for insert to authenticated with check ((select private.is_admin()) and state=''draft'')',item.tablename);
    execute format('create policy admin_edit on private.%I for update to authenticated using ((select private.is_admin()) and state=''draft'') with check ((select private.is_admin()) and state=''draft'')',item.tablename);
  end loop;
end $$;
create trigger settings_touch before update on private.site_settings for each row execute function private.mark_updated();
revoke all on all functions in schema private from public,anon;
grant execute on function private.is_admin() to authenticated;

-- A local trusted verifier can record one successful Pages verification.
-- Approval/insertion of a snapshot is a separate owner operation.
-- Roles are cluster-wide and may outlive a disposable database reset.
do $$
begin
  if not exists (select from pg_roles where rolname='portfolio_verifier') then
    create role portfolio_verifier nologin;
  elsif exists (select from pg_roles where rolname='portfolio_verifier' and
    (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
    or exists (select from pg_auth_members where member='portfolio_verifier'::regrole) then
    raise exception 'Existing verifier role requires privilege review';
  end if;
end $$;
grant usage on schema private to portfolio_verifier;
create function private.verify_release(release uuid, digest text, receipt text) returns void
language plpgsql security definer set search_path='' as $$
declare previous uuid;
begin
  select active_release_id into strict previous from private.site_settings for update;
  update private.publish_history set stage='verified',pages_ref=receipt,verified_at=now()
    where id=release and stage='approved' and snapshot_sha256=digest and previous_id is not distinct from previous;
  if not found then raise exception 'Approval, digest or release base mismatch'; end if;
  update private.site_settings set active_release_id=release;
  insert into private.audit_logs(action,entity_type,entity_id,release_id) values ('verify','release',release,release);
end $$;
revoke all on function private.verify_release(uuid,text,text) from public,anon,authenticated;
grant execute on function private.verify_release(uuid,text,text) to portfolio_verifier;

create function private.guard_release() returns trigger language plpgsql set search_path='' as $$
begin
  -- An Auth deletion may clear only the FK to its former approver.
  if tg_op='UPDATE' and old.requested_by is not null and new.requested_by is null and
    (to_jsonb(old)-'requested_by')=(to_jsonb(new)-'requested_by') then return new; end if;
  if tg_op='DELETE' or old.stage='verified' or
    (to_jsonb(old)-array['stage','pages_ref','verified_at']) is distinct from
    (to_jsonb(new)-array['stage','pages_ref','verified_at']) then
    raise exception 'Immutable approval';
  end if;
  return new;
end $$;
create trigger immutable before update or delete on private.publish_history for each row execute function private.guard_release();
