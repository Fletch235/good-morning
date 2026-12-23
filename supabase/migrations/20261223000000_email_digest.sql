-- Morning email digest: opt-in flag, recipient list for the sender, and a
-- signed unsubscribe link that works without signing in.
-- Apply by pasting into Supabase -> SQL Editor (the Supabase CLI isn't used yet).
-- Safe to re-run. Run it AFTER 20261221000000_create_profiles.sql, and run it
-- again whenever that file is re-run: its `revoke all` also drops the
-- email_digest column grant below.
--
-- Every secret stays inside Postgres: the unsubscribe token is an HMAC checked
-- by a function, so the web app keeps using only the anon key.

create extension if not exists pgcrypto with schema extensions;

-- Opt-in flag. Off for everyone until they tick "Email me each morning".
alter table public.profiles
  add column if not exists email_digest boolean not null default false;

-- The existing profiles_update_own RLS policy already limits updates to the
-- user's own row; this column grant lets them change this one column.
grant update (email_digest) on public.profiles to authenticated;

-- A schema the Data API doesn't expose, for the HMAC key.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.secrets (
  name text primary key,
  value text not null
);
revoke all on private.secrets from public, anon, authenticated;

-- Random key, created once. To invalidate every unsubscribe link ever sent,
-- update this value.
insert into private.secrets (name, value)
values ('email_digest_unsubscribe', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

-- '<user uuid>.<hex hmac-sha256(uuid, key)>'. Tokens don't expire.
create or replace function private.email_digest_token(user_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select user_id::text || '.' || encode(
    extensions.hmac(
      user_id::text,
      (select s.value from private.secrets as s where s.name = 'email_digest_unsubscribe'),
      'sha256'
    ),
    'hex'
  );
$$;

revoke execute on function private.email_digest_token(uuid) from public, anon, authenticated;

-- For the daily sender (fetcher/send_digest.py, service_role key only):
-- opted-in users' addresses, read straight from auth.users so emails are never
-- copied into profiles.
create or replace function public.email_digest_recipients()
returns table (email text, unsubscribe_token text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.email::text, private.email_digest_token(p.id)
  from public.profiles as p
  join auth.users as u on u.id = p.id
  where p.email_digest
    and coalesce(u.email, '') <> '';
$$;

-- Supabase grants execute on new public functions to anon and authenticated
-- by name, so revoke those explicitly as well as public.
revoke execute on function public.email_digest_recipients() from public, anon, authenticated;
grant execute on function public.email_digest_recipients() to service_role;

-- Called by the web app's /api/unsubscribe (anon key, no sign-in needed).
-- Returns true when the token is genuine and the user's digest is now off.
create or replace function public.unsubscribe_email_digest(token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
begin
  if token is null
     or token !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9a-f]{64}$' then
    return false;
  end if;

  uid := split_part(token, '.', 1)::uuid;
  if token <> private.email_digest_token(uid) then
    return false;
  end if;

  update public.profiles set email_digest = false where id = uid;
  return found;
end;
$$;

revoke execute on function public.unsubscribe_email_digest(text) from public;
grant execute on function public.unsubscribe_email_digest(text) to anon, authenticated;
