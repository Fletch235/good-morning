-- RLS check for public.content_items.
-- Paste into Supabase -> SQL Editor AFTER running
-- supabase/migrations/20261222000000_content_items_public_read.sql and click Run.
-- Success = it finishes with no error and the PASS notice. Everything is rolled
-- back at the end, so the fixture rows are never saved.
--
-- What it checks: signed-out visitors (anon) and signed-in users
-- (authenticated) can read content_items but cannot insert, update or delete;
-- service_role (the fetcher's key) can do all three.

begin;

-- Fixture row, inserted as the SQL Editor's superuser. The far-past date can't
-- collide with a real (source, date) row.
insert into public.content_items (source, url, title, difficulty, tags, date)
values ('rls_test', 'https://example.com/rls-test', 'RLS test', 'Easy',
        array['Test'], date '1900-01-01');

-- Runs the read-only checks as `role_name`. Defined in pg_temp so it
-- disappears with the session.
create function pg_temp.check_read_only(role_name text)
returns void
language plpgsql
as $$
declare
  n integer;
begin
  if role_name = 'authenticated' then
    -- Pretend to be a signed-in user, the way Supabase's auth.uid() expects.
    perform set_config('request.jwt.claims',
      json_build_object('sub', 'cccccccc-0000-4000-8000-00000000000c',
                        'role', 'authenticated')::text, true);
  end if;
  execute format('set local role %I', role_name);

  select count(*) into n from public.content_items where source = 'rls_test';
  if n <> 1 then
    raise exception 'FAIL (%): sees % fixture rows, expected 1', role_name, n;
  end if;

  begin
    insert into public.content_items (source, url, title, date)
    values ('rls_test', 'https://example.com/x', 'x', date '1900-01-03');
    raise exception 'FAIL (%): was allowed to insert', role_name;
  exception when insufficient_privilege then
    null; -- expected: select-only grant
  end;

  begin
    update public.content_items set title = 'x' where source = 'rls_test';
    raise exception 'FAIL (%): was allowed to update', role_name;
  exception when insufficient_privilege then
    null; -- expected
  end;

  begin
    delete from public.content_items where source = 'rls_test';
    raise exception 'FAIL (%): was allowed to delete', role_name;
  exception when insufficient_privilege then
    null; -- expected
  end;

  reset role;
end;
$$;

select pg_temp.check_read_only('anon');
select pg_temp.check_read_only('authenticated');

-- The fetcher's role can still write.
set local role service_role;
do $$
declare
  n integer;
begin
  insert into public.content_items (source, url, title, date)
  values ('rls_test', 'https://example.com/rls-test-2', 'RLS test 2', date '1900-01-02');
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL (service_role): insert affected % rows', n;
  end if;

  update public.content_items set title = 'RLS test (updated)'
  where source = 'rls_test' and date = date '1900-01-01';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL (service_role): update affected % rows', n;
  end if;

  delete from public.content_items
  where source = 'rls_test' and date = date '1900-01-02';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL (service_role): delete affected % rows', n;
  end if;
end;
$$;
reset role;

do $$ begin raise notice 'PASS: content_items RLS behaves as expected'; end; $$;

rollback;
