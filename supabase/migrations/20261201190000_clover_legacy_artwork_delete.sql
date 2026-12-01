-- Existing public copies remain at the same address. Only the creator who owns the
-- corresponding object may remove it; private originals use their existing policy.
do $$ begin
if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'clover_public_image_delete_preview') then
create policy clover_public_image_delete_preview on storage.objects
for delete to authenticated using (
  bucket_id = 'clover-artwork' and (select public.clover_is_creator())
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] = 'preview'
  and array_length(storage.foldername(name), 1) = 2
);
end if;
end $$;
