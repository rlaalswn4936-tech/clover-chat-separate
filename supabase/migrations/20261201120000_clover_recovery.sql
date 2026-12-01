begin;

create table clover_private.recovery_email (
  user_id uuid primary key references auth.users(id) on delete cascade,
  verified_email text,
  pending_email text,
  verify_digest text unique,
  verify_until timestamptz,
  reset_digest text unique,
  reset_until timestamptz
);
alter table clover_private.recovery_email enable row level security;

create function public.clover_recovery_status() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when pending_email is not null then 'pending'
    when verified_email is not null then 'verified' else 'none' end
    from clover_private.recovery_email where user_id = (select auth.uid())), 'none');
$$;

create function public.clover_recovery_pending(owner_id uuid, address text, digest text) returns void
language sql security definer set search_path = '' as $$
  insert into clover_private.recovery_email(user_id, pending_email, verify_digest, verify_until)
    values(owner_id, address, digest, now() + interval '1 hour')
  on conflict(user_id) do update set pending_email = excluded.pending_email,
    verify_digest = excluded.verify_digest, verify_until = excluded.verify_until;
$$;

create function public.clover_recovery_confirm(digest text) returns boolean
language sql security definer set search_path = '' as $$
  with confirmed as (
    update clover_private.recovery_email set verified_email = pending_email, pending_email = null,
      verify_digest = null, verify_until = null, reset_digest = null, reset_until = null
    where verify_digest = digest and verify_until > now() and pending_email is not null returning 1
  ) select exists(select 1 from confirmed);
$$;

create function public.clover_recovery_issue(requested text, address text, digest text) returns boolean
language sql security definer set search_path = '' as $$
  with issued as (
    update clover_private.recovery_email r set reset_digest = digest, reset_until = now() + interval '30 minutes'
    from clover_private.usernames n where n.user_id = r.user_id and n.username = requested
      and r.verified_email = address and (r.reset_until is null or r.reset_until < now() + interval '28 minutes') returning 1
  ) select exists(select 1 from issued);
$$;

create function public.clover_recovery_consume(digest text) returns table (owner_id uuid, auth_email text)
language sql security definer set search_path = '' as $$
  update clover_private.recovery_email r set reset_digest = null, reset_until = null
    from auth.users u where u.id = r.user_id and r.reset_digest = digest and r.reset_until > now()
      and r.verified_email is not null and u.email_confirmed_at is not null and not u.is_anonymous
    returning u.id, u.email::text;
$$;

revoke all on function public.clover_recovery_status(), public.clover_recovery_pending(uuid,text,text),
  public.clover_recovery_confirm(text), public.clover_recovery_issue(text,text,text), public.clover_recovery_consume(text)
  from public, anon, authenticated;
grant execute on function public.clover_recovery_status() to authenticated;
grant execute on function public.clover_recovery_pending(uuid,text,text), public.clover_recovery_confirm(text),
  public.clover_recovery_issue(text,text,text), public.clover_recovery_consume(text) to service_role;

commit;
