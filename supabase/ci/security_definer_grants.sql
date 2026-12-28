-- This check relies on the default privileges in stubs.sql, which grant
-- execute on new public functions to both roles, as Supabase does. Without
-- them, a migration that revokes only from public would pass here and still
-- leave the function callable on the hosted database.
--
-- has_function_privilege ignores USAGE on the schema, so a private function is
-- reported even while neither role can reach the private schema.

-- Makes function names print with their schema.
set search_path = '';

do $$
declare
  expected constant regprocedure[] := array[
    -- /api/unsubscribe calls it with the anon key, without requiring sign-in.
    -- The function checks the token's HMAC itself.
    'public.unsubscribe_email_digest(text)'
  ];
  f record;
  wrong text[] := '{}';
begin
  for f in
    select
      oid::regprocedure as name,
      has_function_privilege('anon', oid, 'execute') as anon,
      has_function_privilege('authenticated', oid, 'execute') as authenticated
    from pg_proc
    where prosecdef
      and pronamespace in ('public'::regnamespace, 'private'::regnamespace)
    order by oid::regprocedure::text
  loop
    raise notice '%: anon %, authenticated %', f.name, f.anon, f.authenticated;
    if f.anon <> (f.name = any(expected))
       or f.authenticated <> (f.name = any(expected)) then
      wrong := wrong || f.name::text;
    end if;
  end loop;

  if wrong <> '{}' then
    raise exception 'wrong execute privilege on SECURITY DEFINER functions: %',
      array_to_string(wrong, ', ')
      using hint = 'Revoke execute from public, anon and authenticated, or add '
        'the function to the list in supabase/ci/security_definer_grants.sql '
        'with a reason and grant execute to anon and authenticated.';
  end if;
end;
$$;
