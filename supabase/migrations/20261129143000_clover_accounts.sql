begin;

create schema if not exists clover_private;
revoke all on schema clover_private from public, anon, authenticated;
create table if not exists clover_private.creator_emails (
  email text primary key check (email = lower(trim(email)))
);

-- No client can edit the allowlist. Use the verified auth record, not client metadata.
create or replace function public.clover_is_creator() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join clover_private.creator_emails e on e.email = lower(u.email)
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null
  );
$$;
revoke all on function public.clover_is_creator() from public, anon;
grant execute on function public.clover_is_creator() to authenticated;

create table if not exists public.clover_rooms (
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  scope text not null check (scope in ('preview', 'live')),
  id uuid not null,
  payload jsonb not null,
  deleted boolean not null default false,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (owner, scope, id),
  check ((deleted and payload = '{}'::jsonb) or (
    not deleted and payload->>'id' = id::text and jsonb_typeof(payload->'turns') = 'array'
    and jsonb_typeof(payload->'draft') = 'string' and not (payload ? 'backupCode')
    and octet_length(payload::text) <= 8000000
  ) is true)
);
alter table public.clover_rooms enable row level security;
revoke all on public.clover_rooms from public, anon, authenticated;
grant select on public.clover_rooms to authenticated;
grant insert (owner, scope, id, payload) on public.clover_rooms to authenticated;
grant update (payload, deleted) on public.clover_rooms to authenticated;
create policy clover_room_read on public.clover_rooms for select to authenticated using (owner = (select auth.uid()));
create policy clover_room_create on public.clover_rooms for insert to authenticated with check (owner = (select auth.uid()));
create policy clover_room_change on public.clover_rooms for update to authenticated
  using (owner = (select auth.uid()) and not deleted) with check (owner = (select auth.uid()));

create or replace function clover_private.bump_room_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;
create trigger clover_room_version before update on public.clover_rooms
  for each row execute function clover_private.bump_room_version();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('clover-private','clover-private',false,5242880,array['image/jpeg','image/png','image/webp']),
 ('clover-artwork','clover-artwork',true,5242880,array['image/jpeg','image/png','image/webp'])
 on conflict (id) do nothing;

create policy clover_private_image_read on storage.objects for select to authenticated using (
  bucket_id = 'clover-private' and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy clover_private_image_create on storage.objects for insert to authenticated with check (
  bucket_id = 'clover-private' and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] in ('live','preview')
  and array_length(storage.foldername(name), 1) = 2
);
create policy clover_private_image_delete on storage.objects for delete to authenticated using (
  bucket_id = 'clover-private' and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy clover_public_image_list on storage.objects for select to authenticated using (
  bucket_id = 'clover-artwork' and (select public.clover_is_creator())
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy clover_public_image_create on storage.objects for insert to authenticated with check (
  bucket_id = 'clover-artwork' and (select public.clover_is_creator())
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] in ('live','preview')
  and array_length(storage.foldername(name), 1) = 2
);

commit;
