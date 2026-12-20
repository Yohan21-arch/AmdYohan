-- Server-only capability. No table privileges and no public API functions.
do $$ begin
  if not exists(select from pg_roles where rolname='portfolio_admin_gateway') then
    create role portfolio_admin_gateway nologin;
  elsif exists(select from pg_roles where rolname='portfolio_admin_gateway' and
    (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
    or exists(select from pg_auth_members where member='portfolio_admin_gateway'::regrole) then
    raise exception 'Unexpected gateway privileges';
  end if;
end $$;
grant usage on schema private to portfolio_admin_gateway;
grant execute on function private.is_admin(),private.approve_release(uuid,uuid,text,text) to portfolio_admin_gateway;
create function private.panel_member() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.admins where id=auth.uid() and enabled)
$$;
create function private.panel_tables() returns text[] language sql immutable set search_path='' as $$
 select array['profile','projects','case_studies','project_media','certificates','qualifications',
 'skills','achievements','articles','services','social_links','media_assets','site_settings']
$$;
create function private.panel_read(t text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare records jsonb;
begin
 if not private.is_admin() then raise insufficient_privilege; end if;
 if not(t=any(private.panel_tables()||array['publish_history','audit_logs'])) then raise invalid_parameter_value; end if;
 execute format('select coalesce(jsonb_agg(to_jsonb(r)),''[]''::jsonb) from (select * from private.%I order by %s) r',t,
 case when t='audit_logs' then 'happened_at desc limit 500' when t='publish_history' then 'created_at desc' else 'id' end) into records;
 return records;
end $$;
create function private.panel_fields(t text) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_admin() or not(t=any(private.panel_tables())) then raise insufficient_privilege; end if;
 return (select jsonb_agg(jsonb_build_object('name',column_name,'type',data_type,'required',is_nullable='NO' and column_default is null) order by ordinal_position)
 from information_schema.columns where table_schema='private' and table_name=t
 and column_name not in ('id','updated_at','state','active_release_id','canonical_base','singleton','on_homepage'));
end $$;
create function private.panel_save(t text, row_id uuid, previous timestamptz, patch jsonb, archive boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare k text; cols text; expressions text; assignments text; stamp timestamptz; result uuid;
begin
 if not private.is_admin() then raise insufficient_privilege; end if;
 if not(t=any(private.panel_tables())) or t='media_assets' or jsonb_typeof(patch)<>'object' then raise invalid_parameter_value; end if;
 if t in ('profile','site_settings') and (row_id is null or archive) then raise invalid_parameter_value; end if;
 for k in select jsonb_object_keys(patch) loop
   if not exists(select from jsonb_array_elements(private.panel_fields(t)) f where f->>'name'=k)
     or (row_id is not null and k in ('key','slug','anchor','template_key')) then raise invalid_parameter_value; end if;
 end loop;
 select string_agg(format('%I',key),',' order by key),string_agg(format('x.%I',key),',' order by key),
   string_agg(format('%1$I=x.%1$I',key),',' order by key) into cols,expressions,assignments from jsonb_object_keys(patch) key;
 if row_id is null then
   if archive or cols is null then raise invalid_parameter_value; end if;
   execute format('insert into private.%1$I (%2$s) select %3$s from jsonb_populate_record(null::private.%1$I,$1) x returning id',t,cols,expressions) into result using patch;
 else
   execute format('select updated_at from private.%I where id=$1 for update',t) into stamp using row_id;
   if stamp is null or stamp is distinct from previous then raise exception 'Record changed' using errcode='40001'; end if;
   if archive then
     execute format('update private.%I set state=''archived'' where id=$1',t) using row_id;
   else
     if assignments is null then raise invalid_parameter_value; end if;
     execute format('update private.%1$I r set %2$s%3$s from jsonb_populate_record(null::private.%1$I,$1) x where r.id=$2',
       t,assignments,case when t='site_settings' then '' else ',state=''draft''' end) using patch,row_id;
   end if;
   result:=row_id;
 end if;
 if t='site_settings' then insert into private.audit_logs(actor_id,action,entity_type,entity_id) values(auth.uid(),'UPDATE',t,result); end if;
 return result;
end $$;
revoke all on function private.panel_member(),private.panel_tables(),private.panel_read(text),private.panel_fields(text),private.panel_save(text,uuid,timestamptz,jsonb,boolean) from public,anon,authenticated;
grant execute on function private.panel_member(),private.panel_read(text),private.panel_fields(text),private.panel_save(text,uuid,timestamptz,jsonb,boolean) to portfolio_admin_gateway;
