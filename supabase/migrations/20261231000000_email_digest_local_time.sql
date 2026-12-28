alter table public.profiles
  add column if not exists email_digest_sent_at timestamptz;

comment on column public.profiles.email_digest_sent_at is 'When the run that sent the last morning email started. Null if never. Set only by mark_email_digest_sent().';

create or replace function public.email_digest_recipients_with_last_sent()
returns table (
  user_id uuid,
  email text,
  unsubscribe_token text,
  timezone text,
  last_sent_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    u.email::text,
    private.email_digest_token(p.id),
    p.timezone,
    p.email_digest_sent_at
  from public.profiles as p
  join auth.users as u on u.id = p.id
  where p.email_digest
    and coalesce(u.email, '') <> '';
$$;

revoke execute on function public.email_digest_recipients_with_last_sent() from public, anon, authenticated;
grant execute on function public.email_digest_recipients_with_last_sent() to service_role;

create or replace function public.mark_email_digest_sent(user_id uuid, run_started_at timestamptz)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
  set email_digest_sent_at = run_started_at
  where id = mark_email_digest_sent.user_id;
$$;

revoke execute on function public.mark_email_digest_sent(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.mark_email_digest_sent(uuid, timestamptz) to service_role;
