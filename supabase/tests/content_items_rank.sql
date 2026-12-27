begin;

set local role service_role;
do $$
declare
  titles text[];
begin
  insert into public.content_items (source, url, title, date, rank)
  values ('rank_test_stories', 'https://example.com/1', 'first 1', date '1900-01-01', 1),
         ('rank_test_stories', 'https://example.com/2', 'first 2', date '1900-01-01', 2),
         ('rank_test_stories', 'https://example.com/3', 'first 3', date '1900-01-01', 3)
  on conflict (source, date, rank) do nothing;

  insert into public.content_items (source, url, title, date, rank)
  values ('rank_test_stories', 'https://example.com/4', 'rerun 1', date '1900-01-01', 1),
         ('rank_test_stories', 'https://example.com/5', 'rerun 2', date '1900-01-01', 2),
         ('rank_test_stories', 'https://example.com/6', 'rerun 3', date '1900-01-01', 3)
  on conflict (source, date, rank) do nothing;

  select array_agg(title order by rank) into titles
  from public.content_items where source = 'rank_test_stories';
  if titles is distinct from array['first 1', 'first 2', 'first 3'] then
    raise exception 'FAIL: stories after a rerun are %', titles;
  end if;

  insert into public.content_items (source, url, title, date)
  values ('rank_test_daily', 'https://example.com/a', 'old title', date '1900-01-01')
  on conflict (source, date, rank) do update set title = excluded.title;

  insert into public.content_items (source, url, title, date)
  values ('rank_test_daily', 'https://example.com/a', 'new title', date '1900-01-01')
  on conflict (source, date, rank) do update set title = excluded.title;

  select array_agg(title) into titles
  from public.content_items where source = 'rank_test_daily';
  if titles is distinct from array['new title'] then
    raise exception 'FAIL: daily rows after two upserts are %', titles;
  end if;

  begin
    insert into public.content_items (source, url, title, date)
    values ('rank_test_daily', 'https://example.com/b', 'duplicate', date '1900-01-01');
    raise exception 'FAIL: a second daily row for the same day was allowed';
  exception when unique_violation then
    null;
  end;
end;
$$;
reset role;

do $$ begin raise notice 'PASS: content_items unique rule behaves as expected'; end; $$;

rollback;
