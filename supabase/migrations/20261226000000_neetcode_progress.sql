create table if not exists public.neetcode_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  leetcode_slug text not null check (char_length(leetcode_slug) between 1 and 100),
  done_at timestamptz not null default now(),
  primary key (user_id, leetcode_slug)
);

comment on table public.neetcode_progress is 'NeetCode 150 problems each user has marked done. Written by the web app.';

alter table public.neetcode_progress enable row level security;

drop policy if exists neetcode_progress_select_own on public.neetcode_progress;
create policy neetcode_progress_select_own on public.neetcode_progress
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists neetcode_progress_insert_own on public.neetcode_progress;
create policy neetcode_progress_insert_own on public.neetcode_progress
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

revoke all on public.neetcode_progress from anon, authenticated;
grant select on public.neetcode_progress to authenticated;
grant insert (user_id, leetcode_slug) on public.neetcode_progress to authenticated;
