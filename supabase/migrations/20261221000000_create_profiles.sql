-- profiles: one row per signed-in user, keyed by auth.users.id.
-- Apply by pasting into Supabase -> SQL Editor (the Supabase CLI isn't used yet).
-- Safe to re-run.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  -- IANA time zone name from the browser, e.g. 'Europe/London'.
  -- Filled in by the web app after first sign-in (a trigger can't see the browser).
  timezone text check (timezone is null or char_length(timezone) between 1 and 64),
  created_at timestamptz not null default now()
);

comment on table public.profiles is 'Per-user profile. Row created by trigger on auth.users insert.';

-- Row Level Security: with RLS on and no matching policy, a query sees nothing.
alter table public.profiles enable row level security;

-- (select auth.uid()) instead of auth.uid() lets Postgres evaluate it once per
-- query rather than once per row.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- No insert/delete policies: rows are created by the trigger below and removed
-- by the on delete cascade when the auth user is deleted.

-- Table privileges are checked before RLS. Lock them down to exactly what the
-- policies allow, and only let users change display_name and timezone
-- (not id or created_at).
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, timezone) on public.profiles to authenticated;

-- Create the profile row when a user signs up (magic link or Google alike).
-- security definer: runs as the function owner so it can write to
-- public.profiles even though the auth service's role has no grant.
-- search_path = '' forces fully-qualified names, so nobody can shadow them.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'full_name', -- Google
      new.raw_user_meta_data ->> 'name',
      split_part(new.email, '@', 1)            -- magic link: email prefix
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Only the trigger should call this.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill: users who signed up before this migration.
insert into public.profiles (id, display_name)
select
  u.id,
  coalesce(
    u.raw_user_meta_data ->> 'full_name',
    u.raw_user_meta_data ->> 'name',
    split_part(u.email, '@', 1)
  )
from auth.users as u
on conflict (id) do nothing;
