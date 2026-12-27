create table if not exists public.content_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  content_item_id bigint not null references public.content_items (id),
  solved_at timestamptz not null default now(),
  primary key (user_id, content_item_id)
);

comment on table public.content_progress is 'Daily content items each user has marked solved. Written by the web app.';

alter table public.content_progress enable row level security;

drop policy if exists content_progress_select_own on public.content_progress;
create policy content_progress_select_own on public.content_progress
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists content_progress_insert_own on public.content_progress;
create policy content_progress_insert_own on public.content_progress
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists content_progress_delete_own on public.content_progress;
create policy content_progress_delete_own on public.content_progress
  for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.content_progress from anon, authenticated;
grant select, delete on public.content_progress to authenticated;
grant insert (user_id, content_item_id) on public.content_progress to authenticated;
