create or replace function public.email_digest_neetcode_progress(user_id uuid)
returns table (leetcode_slug text, done_at timestamptz, review_due text, last_review text)
language sql
stable
security definer
set search_path = ''
as $$
  select n.leetcode_slug, n.done_at, n.review_card ->> 'due', n.review_card ->> 'last_review'
  from public.neetcode_progress as n
  where n.user_id = email_digest_neetcode_progress.user_id;
$$;

revoke execute on function public.email_digest_neetcode_progress(uuid) from public, anon, authenticated;
grant execute on function public.email_digest_neetcode_progress(uuid) to service_role;
