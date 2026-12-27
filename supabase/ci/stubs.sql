-- The roles the Data API switches to. service_role is the fetcher's role, and
-- on Supabase it skips Row Level Security.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

alter default privileges in schema public
  grant truncate, references, trigger, maintain on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant execute on functions to anon, authenticated, service_role;
alter default privileges in schema public
  grant update on sequences to anon, authenticated, service_role;

create schema extensions;

create schema auth;

create table auth.users (
  instance_id uuid,
  id uuid primary key,
  aud text,
  role text,
  email text,
  raw_user_meta_data jsonb
);

-- The signed-in user's id, which RLS policies compare with user_id. The tests
-- set request.jwt.claims to choose the user. It is null when signed out.
create function auth.uid()
returns uuid
language sql
stable
as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid;
$$;
