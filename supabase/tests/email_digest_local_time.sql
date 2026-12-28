begin;

insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-00000000000a',
   'authenticated', 'authenticated', 'digest-test-a@example.com', '{}'),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-4000-8000-00000000000b',
   'authenticated', 'authenticated', 'digest-test-b@example.com', '{}');

update public.profiles set email_digest = true, timezone = 'Asia/Tokyo'
where id = 'aaaaaaaa-0000-4000-8000-00000000000a';

do $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'aaaaaaaa-0000-4000-8000-00000000000a',
                      'role', 'authenticated')::text, true);
  set local role authenticated;

  begin
    update public.profiles set email_digest_sent_at = now()
    where id = 'aaaaaaaa-0000-4000-8000-00000000000a';
    raise exception 'FAIL: A was allowed to change their own email_digest_sent_at';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.mark_email_digest_sent('aaaaaaaa-0000-4000-8000-00000000000a', now());
    raise exception 'FAIL: authenticated was allowed to call mark_email_digest_sent()';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.email_digest_recipients_with_last_sent();
    raise exception 'FAIL: authenticated was allowed to call email_digest_recipients_with_last_sent()';
  exception when insufficient_privilege then
    null;
  end;

  reset role;
end;
$$;

set local role anon;
do $$
begin
  begin
    perform public.mark_email_digest_sent('aaaaaaaa-0000-4000-8000-00000000000a', now());
    raise exception 'FAIL: anon was allowed to call mark_email_digest_sent()';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.email_digest_recipients_with_last_sent();
    raise exception 'FAIL: anon was allowed to call email_digest_recipients_with_last_sent()';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
reset role;

set local role service_role;
do $$
declare
  a record;
begin
  select * into a from public.email_digest_recipients_with_last_sent() as r
  where r.user_id = 'aaaaaaaa-0000-4000-8000-00000000000a';

  if a.email is distinct from 'digest-test-a@example.com' then
    raise exception 'FAIL: opted-in user A is missing from email_digest_recipients_with_last_sent()';
  end if;
  if a.timezone is distinct from 'Asia/Tokyo' then
    raise exception 'FAIL: expected A''s time zone, got %', a.timezone;
  end if;
  if a.last_sent_at is not null then
    raise exception 'FAIL: A has a last send before any email was sent';
  end if;

  perform public.mark_email_digest_sent(
    'aaaaaaaa-0000-4000-8000-00000000000a', '2026-12-22 23:59:59+00');

  select * into a from public.email_digest_recipients_with_last_sent() as r
  where r.user_id = 'aaaaaaaa-0000-4000-8000-00000000000a';
  if a.last_sent_at is distinct from '2026-12-22 23:59:59+00'::timestamptz then
    raise exception 'FAIL: marking A as sent did not record the run''s start time';
  end if;
end;
$$;
reset role;

do $$
begin
  if (select email_digest_sent_at from public.profiles
      where id = 'bbbbbbbb-0000-4000-8000-00000000000b') is not null then
    raise exception 'FAIL: marking A as sent also marked B';
  end if;
end;
$$;

do $$ begin raise notice 'PASS: email digest local time behaves as expected'; end; $$;

rollback;
