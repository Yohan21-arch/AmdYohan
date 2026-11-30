insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
select b,b,b='portfolio-public',case when b='portfolio-private' then 10485760 else 31457280 end,array['image/jpeg','image/png','image/webp','video/mp4']
from unnest(array['portfolio-private','portfolio-public']) as b;

-- Uploads are quarantined. Promotion is deliberately unavailable to all clients.
-- Storage's MIME declaration is not byte validation. A future trusted validator
-- must decode before promotion. Quarantine caps every upload at 10 MiB.
create policy portfolio_quarantine_upload on storage.objects for insert to authenticated
with check (bucket_id='portfolio-private' and (select private.is_admin())
  and split_part(name,'/',2)=(select auth.uid())::text
  and name ~ '^uploads/[0-9a-f-]{36}/[a-f0-9]{64}\.(webp|png|jpg|mp4)$');
create policy portfolio_quarantine_read on storage.objects for select to authenticated
using (bucket_id='portfolio-private' and (select private.is_admin())
  and split_part(name,'/',1)='uploads' and split_part(name,'/',2)=(select auth.uid())::text);
-- No update, delete, public insert, bucket mutation or release-prefix grant.
