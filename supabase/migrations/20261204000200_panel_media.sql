alter table private.media_assets add column alt_text text check(length(alt_text)<=500);
create table private.media_workers(id uuid primary key references auth.users);
create table private.media_operations(asset_id uuid primary key references private.media_assets,kind text not null check(kind in ('promote','remove')),actor uuid not null references private.admins);
alter table private.media_workers enable row level security;
alter table private.media_operations enable row level security;
revoke all on private.media_workers,private.media_operations from public,anon,authenticated;
create function private.media_permitted(bucket text,path text,op text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.media_operations o join private.media_assets a on a.id=o.asset_id
 join private.admins m on m.id=o.actor and m.enabled where o.kind=op and
 exists(select from private.media_workers w where w.id=auth.uid()) and
 case when op='promote' then bucket='portfolio-public' and path='approved/'||a.sha256||'.webp'
 else bucket='portfolio-private' and path=a.object_path end)
$$;
revoke all on function private.media_permitted(text,text,text) from public,anon;
grant execute on function private.media_permitted(text,text,text) to authenticated;
create policy validated_promotion on storage.objects for insert to authenticated with check(private.media_permitted(bucket_id,name,'promote'));
-- The Storage insert returns the new row. Only the pending destination is visible.
create policy worker_promotion_read on storage.objects for select to authenticated using(private.media_permitted(bucket_id,name,'promote'));
create policy worker_remove_read on storage.objects for select to authenticated using(private.media_permitted(bucket_id,name,'remove'));
create policy worker_remove on storage.objects for delete to authenticated using(private.media_permitted(bucket_id,name,'remove'));
create function private.panel_media_add(d text,w int,h int,n int,alt text) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; path text:='uploads/'||auth.uid()||'/'||d||'.webp';
begin
 if not private.is_admin() then raise insufficient_privilege; end if;
 if not exists(select from storage.objects where bucket_id='portfolio-private' and name=path) then raise invalid_parameter_value; end if;
 insert into private.media_assets(asset_key,version,bucket,object_path,delivery_path,mime,bytes,sha256,width,height,alt_text)
 values('image-'||d,1,'portfolio-private',path,'assets/image-'||d||'.webp','image/webp',n,d,w,h,alt)
 on conflict(bucket,object_path) do update set state='draft'
 where media_assets.state='archived' returning id into result;
 return coalesce(result,(select id from private.media_assets where bucket='portfolio-private' and object_path=path));
end $$;
create function private.panel_media_action(i uuid, op text, alt text default null) returns void language plpgsql security definer set search_path='' as $$
declare a private.media_assets; edge record; used boolean;
begin
 if not private.is_admin() then raise insufficient_privilege; end if;
 select * into strict a from private.media_assets where id=i for update;
 if a.state='archived' then raise invalid_parameter_value; end if;
 if op='alt' then update private.media_assets set alt_text=alt where id=i; return; end if;
 if a.bucket<>'portfolio-private' or a.object_path<>'uploads/'||auth.uid()||'/'||a.sha256||'.webp' then raise insufficient_privilege; end if;
 if op in ('remove','removed') then
   for edge in select c.conrelid::regclass as tbl,k.attname from pg_constraint c join pg_attribute k on k.attrelid=c.conrelid and k.attnum=c.conkey[1]
     where c.contype='f' and c.confrelid='private.media_assets'::regclass and c.conrelid<>'private.media_operations'::regclass loop
     execute format('select exists(select from %s where %I=$1)',edge.tbl,edge.attname) into used using i;
     if used then raise foreign_key_violation; end if;
   end loop;
 end if;
 if op in ('promote','remove') then
   insert into private.media_operations values(i,op,auth.uid()) on conflict(asset_id) do nothing;
   if not exists(select from private.media_operations where asset_id=i and kind=op and actor=auth.uid()) then raise serialization_failure; end if;
 elsif op='promoted' then
   if not exists(select from private.media_operations where asset_id=i and kind='promote' and actor=auth.uid()) or
      not exists(select from storage.objects where bucket_id='portfolio-public' and name='approved/'||a.sha256||'.webp') then raise invalid_parameter_value; end if;
   update private.media_assets set bucket='portfolio-public',object_path='approved/'||a.sha256||'.webp' where id=i;
   delete from private.media_operations where asset_id=i;
 elsif op='removed' then
   if not exists(select from private.media_operations where asset_id=i and kind='remove' and actor=auth.uid()) or
      exists(select from storage.objects where bucket_id=a.bucket and name=a.object_path) then raise invalid_parameter_value; end if;
   update private.media_assets set state='archived' where id=i;
   delete from private.media_operations where asset_id=i;
 else raise invalid_parameter_value; end if;
end $$;
revoke all on function private.panel_media_action(uuid,text,text), private.panel_media_add(text,int,int,int,text) from public,anon,authenticated;
grant execute on function private.panel_media_action(uuid,text,text), private.panel_media_add(text,int,int,int,text) to portfolio_admin_gateway;

-- Serialize new references with the quarantine removal reservation.
create function private.check_panel_media() returns trigger
language plpgsql security definer set search_path='' as $$
declare field text; asset uuid;
begin
 foreach field in array tg_argv loop
   asset:=(to_jsonb(new)->>field)::uuid;
   if asset is null then continue; end if;
   perform 1 from private.media_assets where id=asset and state<>'archived' for share;
   if not found or exists(select from private.media_operations where asset_id=asset and kind='remove')
     then raise foreign_key_violation; end if;
 end loop;
 return new;
end $$;
revoke all on function private.check_panel_media() from public,anon,authenticated;
create trigger check_media before insert or update of asset_id,poster_id on private.project_media
 for each row execute function private.check_panel_media('asset_id','poster_id');
create trigger check_media before insert or update of full_id,preview_id on private.certificates
 for each row execute function private.check_panel_media('full_id','preview_id');
create trigger check_media before insert or update of cover_id on private.projects
 for each row execute function private.check_panel_media('cover_id');
create trigger check_media before insert or update of portrait_id on private.profile
 for each row execute function private.check_panel_media('portrait_id');
