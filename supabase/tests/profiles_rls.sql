-- RLS check for public.profiles with two test accounts.
-- Paste into Supabase -> SQL Editor AFTER running the migration and click Run.
-- Success = it finishes with no error. Everything is rolled back at the end,
-- so the two fake users are never saved.
--
-- How it works: Supabase's auth.uid() reads the user id from the
-- request.jwt.claims setting, so setting that plus `set local role
-- authenticated` makes the following queries run exactly as that user would
-- from the browser.

begin;

-- Two fake users. Inserting into auth.users fires the on_auth_user_created trigger.
insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-00000000000a',
   'authenticated', 'authenticated', 'rls-test-a@example.com', '{"full_name": "Test A"}'),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-4000-8000-00000000000b',
   'authenticated', 'authenticated', 'rls-test-b@example.com', '{}');

-- Trigger created both profiles with sensible display names.
do $$
begin
  if (select count(*) from public.profiles
      where id in ('aaaaaaaa-0000-4000-8000-00000000000a',
                   'bbbbbbbb-0000-4000-8000-00000000000b')) <> 2 then
    raise exception 'FAIL: trigger did not create 2 profile rows';
  end if;
  if (select display_name from public.profiles
      where id = 'aaaaaaaa-0000-4000-8000-00000000000a') is distinct from 'Test A' then
    raise exception 'FAIL: display_name for A should come from full_name';
  end if;
  if (select display_name from public.profiles
      where id = 'bbbbbbbb-0000-4000-8000-00000000000b') is distinct from 'rls-test-b' then
    raise exception 'FAIL: display_name for B should fall back to the email prefix';
  end if;
end;
$$;

-- Runs the per-user checks as `me`, with `other` as the row that must stay hidden.
-- Defined in pg_temp so it disappears with the session.
create function pg_temp.check_user_isolation(me uuid, other uuid)
returns void
language plpgsql
as $$
declare
  n integer;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into n from public.profiles;
  if n <> 1 then
    raise exception 'FAIL (%): sees % profile rows, expected only their own', me, n;
  end if;
  if not exists (select 1 from public.profiles where id = me) then
    raise exception 'FAIL (%): cannot see their own row', me;
  end if;

  update public.profiles set timezone = 'Etc/UTC' where id = other;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FAIL (%): was able to update another user''s row', me;
  end if;

  update public.profiles set timezone = 'America/New_York' where id = me;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL (%): could not update their own timezone', me;
  end if;

  begin
    update public.profiles set created_at = now() where id = me;
    raise exception 'FAIL (%): was allowed to update created_at', me;
  exception when insufficient_privilege then
    null; -- expected: only display_name and timezone are updatable
  end;

  begin
    insert into public.profiles (id) values (gen_random_uuid());
    raise exception 'FAIL (%): was allowed to insert a profile', me;
  exception when insufficient_privilege then
    null; -- expected: no insert grant
  end;

  reset role;
end;
$$;

select pg_temp.check_user_isolation('aaaaaaaa-0000-4000-8000-00000000000a',
                                    'bbbbbbbb-0000-4000-8000-00000000000b');
select pg_temp.check_user_isolation('bbbbbbbb-0000-4000-8000-00000000000b',
                                    'aaaaaaaa-0000-4000-8000-00000000000a');

-- B's update to A's row really did nothing (checked as the superuser).
do $$
begin
  if (select timezone from public.profiles
      where id = 'aaaaaaaa-0000-4000-8000-00000000000a') is distinct from 'America/New_York' then
    raise exception 'FAIL: A''s timezone was changed by someone else';
  end if;
end;
$$;

-- Signed-out visitors (anon key) get no access at all.
set local role anon;
do $$
begin
  perform 1 from public.profiles;
  raise exception 'FAIL: anon was allowed to select from profiles';
exception when insufficient_privilege then
  null; -- expected
end;
$$;
reset role;

do $$ begin raise notice 'PASS: profiles RLS behaves as expected'; end; $$;

rollback;
