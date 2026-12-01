-- Supabase Auth sets email confirmation after the initial auth.users insert.
-- Only server-controlled app metadata is needed to reserve the username here.
create or replace function clover_private.register_username() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email like '%@accounts.cloverchat.invalid' then
    if new.raw_app_meta_data->>'clover_username' is null then
      raise exception 'Reserved account address';
    end if;
    insert into clover_private.usernames(username, user_id)
    values (new.raw_app_meta_data->>'clover_username', new.id);
  end if;
  return new;
end;
$$;
