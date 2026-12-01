begin;

-- GoTrue can persist trusted app metadata in a separate statement during account creation.
create or replace function clover_private.register_username() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  chosen text := new.raw_app_meta_data->>'clover_username';
begin
  if new.email like '%@accounts.cloverchat.invalid' and chosen is not null then
    insert into clover_private.usernames(username, user_id) values (chosen, new.id)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

create or replace trigger clover_register_username after insert or update of raw_app_meta_data on auth.users
for each row execute function clover_private.register_username();

commit;
