-- Apply when the image-management version is published, not during preview work.
create policy clover_public_image_delete_live on storage.objects
for delete to authenticated using (
  bucket_id = 'clover-artwork' and (select public.clover_is_creator())
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] = 'live'
  and array_length(storage.foldername(name), 1) = 2
);
