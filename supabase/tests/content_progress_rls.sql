begin;

insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-00000000000a',
   'authenticated', 'authenticated', 'rls-test-a@example.com', '{}'),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-4000-8000-00000000000b',
   'authenticated', 'authenticated', 'rls-test-b@example.com', '{}');

insert into public.content_items (source, url, title, date)
values
  ('rls-test', 'https://example.com/1', 'RLS test item 1', '2000-01-01'),
  ('rls-test', 'https://example.com/2', 'RLS test item 2', '2000-01-02');

insert into public.content_progress (user_id, content_item_id)
select u.id, i.id
from auth.users u, public.content_items i
where u.id in ('aaaaaaaa-0000-4000-8000-00000000000a', 'bbbbbbbb-0000-4000-8000-00000000000b')
  and i.source = 'rls-test' and i.date = '2000-01-01';

create function pg_temp.check_progress_isolation(me uuid, other uuid, item1 bigint, item2 bigint)
returns void
language plpgsql
as $$
declare
  n integer;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into n from public.content_progress where user_id = me;
  if n <> 1 then
    raise exception 'FAIL (%): sees % of their own rows, expected 1', me, n;
  end if;
  select count(*) into n from public.content_progress where user_id = other;
  if n <> 0 then
    raise exception 'FAIL (%): sees % of another user''s rows', me, n;
  end if;

  insert into public.content_progress (user_id, content_item_id) values (me, item2)
    on conflict (user_id, content_item_id) do nothing;
  insert into public.content_progress (user_id, content_item_id) values (me, item2)
    on conflict (user_id, content_item_id) do nothing;
  select count(*) into n from public.content_progress;
  if n <> 2 then
    raise exception 'FAIL (%): has % rows after marking a second item solved, expected 2', me, n;
  end if;

  begin
    insert into public.content_progress (user_id, content_item_id) values (other, item2);
    raise exception 'FAIL (%): was allowed to insert progress for another user', me;
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.content_progress set solved_at = now() - interval '1 day' where user_id = me;
    raise exception 'FAIL (%): was allowed to update progress', me;
  exception when insufficient_privilege then
    null;
  end;

  delete from public.content_progress where user_id = me and content_item_id = item1;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL (%): deleted % rows when undoing their own item, expected 1', me, n;
  end if;

  begin
    insert into public.content_progress (user_id, content_item_id, solved_at)
    values (me, item1, now() - interval '1 day');
    raise exception 'FAIL (%): was allowed to set solved_at', me;
  exception when insufficient_privilege then
    null;
  end;

  -- No WHERE on purpose: with one, Postgres also applies the select policy,
  -- which would hide a delete policy that is too loose. RLS raises no error
  -- here, so check that only the user's own remaining row was deleted.
  delete from public.content_progress;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL (%): an unfiltered delete removed % rows, expected only their own 1', me, n;
  end if;
  insert into public.content_progress (user_id, content_item_id) values (me, item2);

  reset role;
end;
$$;

select pg_temp.check_progress_isolation(a, b, item1, item2),
       pg_temp.check_progress_isolation(b, a, item1, item2)
from (
  select 'aaaaaaaa-0000-4000-8000-00000000000a'::uuid as a,
         'bbbbbbbb-0000-4000-8000-00000000000b'::uuid as b,
         (select id from public.content_items where source = 'rls-test' and date = '2000-01-01') as item1,
         (select id from public.content_items where source = 'rls-test' and date = '2000-01-02') as item2
) ids;

do $$
declare
  remaining text[];
begin
  select array_agg(p.user_id || ' ' || i.title order by p.user_id, i.title) into remaining
  from public.content_progress p
  join public.content_items i on i.id = p.content_item_id
  where i.source = 'rls-test';
  if remaining is distinct from array[
    'aaaaaaaa-0000-4000-8000-00000000000a RLS test item 2',
    'bbbbbbbb-0000-4000-8000-00000000000b RLS test item 2'
  ] then
    raise exception 'FAIL: unexpected rows left after both users ran: %', remaining;
  end if;
end;
$$;

set local role anon;
do $$
begin
  perform 1 from public.content_progress;
  raise exception 'FAIL: anon was allowed to select from content_progress';
exception when insufficient_privilege then
  null;
end;
$$;
do $$
begin
  insert into public.content_progress (user_id, content_item_id)
  values ('aaaaaaaa-0000-4000-8000-00000000000a', 1);
  raise exception 'FAIL: anon was allowed to insert into content_progress';
exception when insufficient_privilege then
  null;
end;
$$;
do $$
begin
  delete from public.content_progress;
  raise exception 'FAIL: anon was allowed to delete from content_progress';
exception when insufficient_privilege then
  null;
end;
$$;
reset role;

do $$ begin raise notice 'PASS: content_progress RLS behaves as expected'; end; $$;

rollback;
