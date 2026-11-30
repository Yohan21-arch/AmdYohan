-- Validate every catalog-to-catalog foreign key against the release selection.
-- Constraint/table names come only from the private catalog, never callers.
create function private.check_release_graph() returns trigger
language plpgsql set search_path='' as $$
declare edge record; invalid boolean;
begin
  for edge in
    select child.relname as child, parent.relname as parent, col.attname as fk
      from pg_constraint c
      join pg_class child on child.oid=c.conrelid
      join pg_class parent on parent.oid=c.confrelid
      join pg_attribute col on col.attrelid=child.oid and col.attnum=c.conkey[1]
      where c.contype='f' and child.relnamespace='private'::regnamespace
        and parent.relnamespace='private'::regnamespace
        and exists(select from pg_attribute where attrelid=child.oid and attname='state')
        and exists(select from pg_attribute where attrelid=parent.oid and attname='state')
  loop
    execute format('select exists(select from private.%I c join private.%I p on c.%I=p.id
      where c.state=''published'' and p.state<>''published'')',edge.child,edge.parent,edge.fk)
      into invalid;
    if invalid then raise exception 'Unpublished dependency %.%',edge.child,edge.fk using errcode='23514'; end if;
  end loop;
  if exists(select from private.media_assets where state='published' and bucket='portfolio-private') then
    raise exception 'Private object in release' using errcode='23514';
  end if;
  return new;
end $$;
create trigger approved_graph before insert on private.publish_history
for each row execute function private.check_release_graph();
-- Approval is an MFA-gated owner action for a reviewed artifact. No deployment
-- credentials, network requests or changes to the active version happen here.
create function private.approve_release(request uuid, base uuid, digest text, source_sha text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; current_base uuid;
begin
  if not private.is_admin() then raise insufficient_privilege; end if;
  select active_release_id into strict current_base from private.site_settings for update;
  if current_base is distinct from base then raise exception 'Stale preview'; end if;
  insert into private.publish_history(request_key,previous_id,requested_by,snapshot_sha256,source_commit)
    values(request,base,auth.uid(),digest,source_sha) returning id into result;
  insert into private.audit_logs(actor_id,action,entity_type,entity_id,release_id)
    values(auth.uid(),'approve','release',result,result);
  return result;
end $$;
revoke all on function private.approve_release(uuid,uuid,text,text) from public,anon;
grant execute on function private.approve_release(uuid,uuid,text,text) to authenticated;
