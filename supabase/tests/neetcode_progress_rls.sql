begin;

insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-00000000000a',
   'authenticated', 'authenticated', 'rls-test-a@example.com', '{}'),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-4000-8000-00000000000b',
   'authenticated', 'authenticated', 'rls-test-b@example.com', '{}');

insert into public.neetcode_progress (user_id, leetcode_slug)
values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'contains-duplicate'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'contains-duplicate');

create function pg_temp.check_progress_isolation(me uuid, other uuid)
returns void
language plpgsql
as $$
declare
  n integer;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into n from public.neetcode_progress where user_id = me;
  if n <> 1 then
    raise exception 'FAIL (%): sees % of their own rows, expected 1', me, n;
  end if;
  select count(*) into n from public.neetcode_progress where user_id = other;
  if n <> 0 then
    raise exception 'FAIL (%): sees % of another user''s rows', me, n;
  end if;

  insert into public.neetcode_progress (user_id, leetcode_slug) values (me, 'valid-anagram')
    on conflict (user_id, leetcode_slug) do nothing;
  insert into public.neetcode_progress (user_id, leetcode_slug) values (me, 'valid-anagram')
    on conflict (user_id, leetcode_slug) do nothing;
  select count(*) into n from public.neetcode_progress;
  if n <> 2 then
    raise exception 'FAIL (%): has % rows after marking a second problem done, expected 2', me, n;
  end if;

  begin
    insert into public.neetcode_progress (user_id, leetcode_slug) values (other, 'two-sum');
    raise exception 'FAIL (%): was allowed to insert progress for another user', me;
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.neetcode_progress (user_id, leetcode_slug, done_at)
    values (me, 'two-sum', now() - interval '1 day');
    raise exception 'FAIL (%): was allowed to set done_at', me;
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.neetcode_progress set leetcode_slug = 'two-sum' where user_id = me;
    raise exception 'FAIL (%): was allowed to update progress', me;
  exception when insufficient_privilege then
    null;
  end;

  begin
    delete from public.neetcode_progress where user_id = me;
    raise exception 'FAIL (%): was allowed to delete progress', me;
  exception when insufficient_privilege then
    null;
  end;

  reset role;
end;
$$;

select pg_temp.check_progress_isolation('aaaaaaaa-0000-4000-8000-00000000000a',
                                        'bbbbbbbb-0000-4000-8000-00000000000b');
select pg_temp.check_progress_isolation('bbbbbbbb-0000-4000-8000-00000000000b',
                                        'aaaaaaaa-0000-4000-8000-00000000000a');

set local role anon;
do $$
begin
  perform 1 from public.neetcode_progress;
  raise exception 'FAIL: anon was allowed to select from neetcode_progress';
exception when insufficient_privilege then
  null;
end;
$$;
do $$
begin
  insert into public.neetcode_progress (user_id, leetcode_slug)
  values ('aaaaaaaa-0000-4000-8000-00000000000a', 'two-sum');
  raise exception 'FAIL: anon was allowed to insert into neetcode_progress';
exception when insufficient_privilege then
  null;
end;
$$;
reset role;

do $$ begin raise notice 'PASS: neetcode_progress RLS behaves as expected'; end; $$;

rollback;
