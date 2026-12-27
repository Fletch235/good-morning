do $$
declare
  source_date_constraint text;
begin
  select c.conname into source_date_constraint
  from pg_constraint c
  where c.conrelid = 'public.content_items'::regclass
    and c.contype = 'u'
    and (
      select array_agg(a.attname::text order by a.attname)
      from pg_attribute a
      where a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    ) = array['date', 'source'];

  if source_date_constraint is not null then
    execute format('alter table public.content_items drop constraint %I', source_date_constraint);
  end if;
end;
$$;

alter table public.content_items add column if not exists rank smallint not null default 1;
alter table public.content_items add column if not exists discussion_url text;

-- Not a partial index: the API's on_conflict can't target one.
create unique index if not exists content_items_source_date_rank_key
  on public.content_items (source, date, rank);

comment on table public.content_items is 'Shared daily content (one row per source, day and rank). Public read; written only by the fetcher with the service_role key.';
comment on column public.content_items.rank is 'Position within the source''s day, from 1. Always 1 for sources with one item a day.';
comment on column public.content_items.discussion_url is 'Hacker News comments page. Null for other sources.';
