begin;

insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-00000000000a',
   'authenticated', 'authenticated', 'digest-test-a@example.com', '{}'),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-4000-8000-00000000000b',
   'authenticated', 'authenticated', 'digest-test-b@example.com', '{}');

insert into public.neetcode_progress (user_id, leetcode_slug, done_at, review_card)
values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'contains-duplicate', '2026-12-20 10:00:00+00',
   '{"due": "2026-12-23T10:00:00.000Z", "last_review": "2026-12-20T10:00:00.000Z"}'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'valid-anagram', '2026-12-21 10:00:00+00', null),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '3sum', '2026-12-21 10:00:00+00', '1e5000'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'two-sum', '2026-12-22 10:00:00+00', null);

do $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', 'aaaaaaaa-0000-4000-8000-00000000000a',
                      'role', 'authenticated')::text, true);
  set local role authenticated;

  begin
    perform public.email_digest_neetcode_progress('aaaaaaaa-0000-4000-8000-00000000000a');
    raise exception 'FAIL: authenticated was allowed to call email_digest_neetcode_progress()';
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
    perform public.email_digest_neetcode_progress('aaaaaaaa-0000-4000-8000-00000000000a');
    raise exception 'FAIL: anon was allowed to call email_digest_neetcode_progress()';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
reset role;

set local role service_role;
do $$
declare
  actual jsonb;
begin
  select jsonb_agg(jsonb_build_array(p.leetcode_slug, p.done_at = '2026-12-20 10:00:00+00',
                                     p.review_due, p.last_review)
                   order by p.leetcode_slug collate "C")
  into actual
  from public.email_digest_neetcode_progress('aaaaaaaa-0000-4000-8000-00000000000a') as p;

  if actual is distinct from '[
    ["3sum", false, null, null],
    ["contains-duplicate", true, "2026-12-23T10:00:00.000Z", "2026-12-20T10:00:00.000Z"],
    ["valid-anagram", false, null, null]
  ]'::jsonb then
    raise exception 'FAIL: expected exactly A''s progress, got %', actual;
  end if;
end;
$$;
reset role;

do $$ begin raise notice 'PASS: email digest NeetCode progress behaves as expected'; end; $$;

rollback;
