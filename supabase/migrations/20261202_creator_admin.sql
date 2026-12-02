-- 제작자 권한 관리: 새 표와 함수만 추가한다. 기존 표·행·함수는 바꾸지 않는다.
create table if not exists clover_private.creator_admins (user_id uuid primary key);
create table if not exists clover_private.creator_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid not null, target uuid not null, action text not null check (action in ('grant','revoke','denied'))
);
alter table clover_private.creator_admins enable row level security;
alter table clover_private.creator_audit enable row level security;

insert into clover_private.creator_admins (user_id)
select user_id from clover_private.usernames where username = 'cloverchat_cha'
on conflict do nothing;

create or replace function public.clover_is_root() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from clover_private.creator_admins a join clover_private.creator_users c using (user_id)
    where a.user_id = (select auth.uid()));
$$;

create or replace function public.clover_creator_list()
returns table (user_id uuid, username text, is_root boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.clover_is_root() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select c.user_id, u.username, exists (select 1 from clover_private.creator_admins a where a.user_id = c.user_id)
    from clover_private.creator_users c left join clover_private.usernames u on u.user_id = c.user_id order by u.username;
end $$;

create or replace function public.clover_account_search(term text)
returns table (user_id uuid, username text, is_creator boolean, is_root boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.clover_is_root() then raise exception 'forbidden' using errcode = '42501'; end if;
  if term is null or length(trim(term)) < 2 or length(term) > 24 then return; end if;
  return query select u.user_id, u.username,
      exists (select 1 from clover_private.creator_users c where c.user_id = u.user_id),
      exists (select 1 from clover_private.creator_admins a where a.user_id = u.user_id)
    from clover_private.usernames u
    where lower(u.username) like '%' || replace(replace(lower(trim(term)), '%', ''), '_', '\_') || '%' escape '\'
    order by u.username limit 20;
end $$;

create or replace function public.clover_creator_set(target uuid, make_creator boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not public.clover_is_root() then raise exception 'forbidden' using errcode = '42501'; end if;
  if exists (select 1 from clover_private.creator_admins where user_id = target) then
    insert into clover_private.creator_audit (actor, target, action) values (me, target, 'denied');
    return 'root';
  end if;
  if not exists (select 1 from clover_private.usernames where user_id = target) then return 'missing'; end if;
  if make_creator then
    insert into clover_private.creator_users (user_id) values (target) on conflict do nothing;
    insert into clover_private.creator_audit (actor, target, action) values (me, target, 'grant');
  else
    delete from clover_private.creator_users where user_id = target;
    insert into clover_private.creator_audit (actor, target, action) values (me, target, 'revoke');
  end if;
  return 'ok';
end $$;

create or replace function public.clover_creator_audit()
returns table (at timestamptz, actor_name text, target_name text, action text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.clover_is_root() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select l.at, a.username, t.username, l.action from clover_private.creator_audit l
    left join clover_private.usernames a on a.user_id = l.actor left join clover_private.usernames t on t.user_id = l.target
    order by l.at desc, l.id desc limit 50;
end $$;

revoke all on function public.clover_is_root(), public.clover_creator_list(), public.clover_account_search(text), public.clover_creator_set(uuid, boolean), public.clover_creator_audit() from public, anon;
grant execute on function public.clover_is_root(), public.clover_creator_list(), public.clover_account_search(text), public.clover_creator_set(uuid, boolean), public.clover_creator_audit() to authenticated;

-- 되돌리기(새로 만든 것만 삭제):
-- drop function public.clover_is_root(), public.clover_creator_list(), public.clover_account_search(text), public.clover_creator_set(uuid, boolean), public.clover_creator_audit();
-- drop table clover_private.creator_audit, clover_private.creator_admins;
