-- Re-run this after re-running 20261226000000_neetcode_progress.sql: its
-- "revoke all" also removes the column grants below.
alter table public.neetcode_progress add column if not exists review_card jsonb;

comment on column public.neetcode_progress.review_card is 'ts-fsrs card holding the next due date. Null for problems marked done before ratings existed. Written by the web app.';

drop policy if exists neetcode_progress_update_own on public.neetcode_progress;
create policy neetcode_progress_update_own on public.neetcode_progress
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant insert (review_card), update (review_card) on public.neetcode_progress to authenticated;
