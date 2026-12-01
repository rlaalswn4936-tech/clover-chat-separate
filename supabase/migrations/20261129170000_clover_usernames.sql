begin;

create table clover_private.usernames (
  username text primary key check (username ~ '^[a-z0-9_]{4,24}$'),
  user_id uuid not null unique references auth.users(id) on delete cascade
);
create table clover_private.creator_users (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table clover_private.account_limits (
  key text not null,
  window_id bigint not null,
  hits integer not null,
  primary key (window_id, key)
);
alter table clover_private.usernames enable row level security;
alter table clover_private.creator_users enable row level security;
alter table clover_private.account_limits enable row level security;

-- Preserve previously granted roles, without granting roles to future signups.
insert into clover_private.creator_users(user_id)
select u.id from auth.users u join clover_private.creator_emails e on e.email = lower(u.email)
where u.email_confirmed_at is not null and not u.is_anonymous;

create or replace function public.clover_is_creator() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from clover_private.creator_users where user_id = (select auth.uid()));
$$;

-- The auth account and its unique username are created in the same transaction.
-- app_metadata is written by the admin function, not by the person signing up.
create function clover_private.register_username() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email like '%@accounts.cloverchat.invalid' then
    if new.raw_app_meta_data->>'clover_username' is null or new.email_confirmed_at is null then
      raise exception 'Reserved account address';
    end if;
    insert into clover_private.usernames(username, user_id)
    values (new.raw_app_meta_data->>'clover_username', new.id);
  end if;
  return new;
end;
$$;
create trigger clover_register_username after insert on auth.users
for each row execute function clover_private.register_username();

create function public.clover_my_username() returns text
language sql stable security definer set search_path = '' as $$
  select username from clover_private.usernames where user_id = (select auth.uid());
$$;

create function public.clover_link_username(requested text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  chosen text := lower(btrim(requested));
  saved text;
begin
  if chosen is null or chosen !~ '^[a-z0-9_]{4,24}$' then raise sqlstate '22023'; end if;
  if not exists (select 1 from auth.users where id = owner_id and email_confirmed_at is not null and not is_anonymous) then
    raise sqlstate '42501';
  end if;
  insert into clover_private.usernames(username, user_id) values (chosen, owner_id)
    on conflict (user_id) do nothing;
  select username into saved from clover_private.usernames where user_id = owner_id;
  return saved;
end;
$$;

create function public.clover_username_email(requested text) returns text
language sql stable security definer set search_path = '' as $$
  select u.email from clover_private.usernames n join auth.users u on u.id = n.user_id
  where n.username = requested and u.email_confirmed_at is not null and not u.is_anonymous;
$$;

create function public.clover_account_limit(bucket text, maximum integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  slot bigint := floor(extract(epoch from now()) / 300);
  total integer;
begin
  insert into clover_private.account_limits as limits (key, window_id, hits) values (bucket, slot, 1)
    on conflict (window_id, key) do update set hits = limits.hits + 1 where limits.hits < maximum
    returning hits into total;
  if random() < 0.02 then delete from clover_private.account_limits where window_id < slot - 12; end if;
  return total is not null;
end;
$$;

revoke all on function public.clover_my_username(), public.clover_link_username(text), public.clover_username_email(text), public.clover_account_limit(text, integer)
from public, anon, authenticated;
grant execute on function public.clover_my_username(), public.clover_link_username(text) to authenticated;
grant execute on function public.clover_username_email(text), public.clover_account_limit(text, integer) to service_role;

commit;
