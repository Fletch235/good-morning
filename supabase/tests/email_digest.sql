-- Check for the morning email digest (profiles.email_digest, the recipients
-- function and the signed unsubscribe link).
-- Paste into Supabase -> SQL Editor AFTER running
-- 20261223000000_email_digest.sql and click Run.
-- Success = it finishes with no error and a PASS notice. Everything is rolled
-- back at the end, so the two fake users are never saved.
--
-- Same technique as profiles_rls.sql: request.jwt.claims plus `set local role`
-- makes the queries run exactly as that role would through the Data API.

begin;

insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-00000000000a',
   'authenticated', 'authenticated', 'digest-test-a@example.com', '{}'),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-4000-8000-00000000000b',
   'authenticated', 'authenticated', 'digest-test-b@example.com', '{}');

-- New profiles are opted out.
do $$
begin
  if exists (select 1 from public.profiles
             where id in ('aaaaaaaa-0000-4000-8000-00000000000a',
                          'bbbbbbbb-0000-4000-8000-00000000000b')
               and email_digest) then
    raise exception 'FAIL: new profiles should default to email_digest = false';
  end if;
end;
$$;

-- As user A: can opt themselves in, can't touch B, can't list recipients.
do $$
declare
  n integer;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'aaaaaaaa-0000-4000-8000-00000000000a',
                      'role', 'authenticated')::text, true);
  set local role authenticated;

  update public.profiles set email_digest = true
  where id = 'aaaaaaaa-0000-4000-8000-00000000000a';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL: A could not turn on their own email_digest';
  end if;

  update public.profiles set email_digest = true
  where id = 'bbbbbbbb-0000-4000-8000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FAIL: A was able to change B''s email_digest';
  end if;

  begin
    perform public.email_digest_recipients();
    raise exception 'FAIL: authenticated was allowed to call email_digest_recipients()';
  exception when insufficient_privilege then
    null; -- expected
  end;

  begin
    perform private.email_digest_token('aaaaaaaa-0000-4000-8000-00000000000a');
    raise exception 'FAIL: authenticated was allowed to mint unsubscribe tokens';
  exception when insufficient_privilege then
    null; -- expected
  end;

  reset role;
end;
$$;

-- Signed-out visitors can't list recipients or read profiles.
set local role anon;
do $$
begin
  begin
    perform public.email_digest_recipients();
    raise exception 'FAIL: anon was allowed to call email_digest_recipients()';
  exception when insufficient_privilege then
    null; -- expected
  end;

  begin
    perform 1 from public.profiles;
    raise exception 'FAIL: anon was allowed to select from profiles';
  exception when insufficient_privilege then
    null; -- expected
  end;
end;
$$;
reset role;

-- As service_role (the sender): A is listed with a well-formed token, B isn't.
-- Real opted-in users may also be listed, so only the test rows are checked.
set local role service_role;
do $$
declare
  tok text;
begin
  select r.unsubscribe_token into tok
  from public.email_digest_recipients() as r
  where r.email = 'digest-test-a@example.com';

  if tok is null then
    raise exception 'FAIL: opted-in user A is missing from email_digest_recipients()';
  end if;
  if tok !~ '^aaaaaaaa-0000-4000-8000-00000000000a\.[0-9a-f]{64}$' then
    raise exception 'FAIL: unexpected unsubscribe token format';
  end if;
  if exists (select 1 from public.email_digest_recipients() as r
             where r.email = 'digest-test-b@example.com') then
    raise exception 'FAIL: opted-out user B is in email_digest_recipients()';
  end if;

  perform set_config('digest_test.token', tok, true);
end;
$$;
reset role;

-- As anon (someone clicking the email link): bad tokens are rejected, the real
-- one turns the digest off.
set local role anon;
do $$
declare
  tok text := current_setting('digest_test.token');
  tampered text := left(tok, -1) || case when right(tok, 1) = '0' then '1' else '0' end;
begin
  if public.unsubscribe_email_digest(tampered) then
    raise exception 'FAIL: a tampered token was accepted';
  end if;
  if public.unsubscribe_email_digest('garbage') then
    raise exception 'FAIL: a malformed token was accepted';
  end if;
  if public.unsubscribe_email_digest(null) then
    raise exception 'FAIL: a null token was accepted';
  end if;
  if not public.unsubscribe_email_digest(tok) then
    raise exception 'FAIL: the genuine token was rejected';
  end if;
end;
$$;
reset role;

-- Checked as the superuser: A is now opted out, so they won't be emailed.
do $$
begin
  if (select email_digest from public.profiles
      where id = 'aaaaaaaa-0000-4000-8000-00000000000a') then
    raise exception 'FAIL: unsubscribe did not turn off A''s email_digest';
  end if;
end;
$$;

do $$ begin raise notice 'PASS: email digest behaves as expected'; end; $$;

rollback;
