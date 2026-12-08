-- Suite: Compass's scrubbed counts for R&D (20261208200000_compass_metrics.sql)
--
-- Only the compass-metrics key, with no session, reads the counts. The owner's
-- session, a member, the connector, the Compass job key and a wrong key are all
-- refused. What comes back is counts per signal id and the composer's month: never
-- card text, why, evidence ids, action args, dedupe keys or times.

begin;
create extension if not exists pgtap with schema extensions;

select plan(19);

create function pg_temp.make_user(p_email text)
returns uuid
language sql
as $$
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, now(), now())
  returning id;
$$;

create function pg_temp.act_as(p_user uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.headers', '{}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- A script or job: the anon key, no session, and the given x-compass-job header.
create function pg_temp.act_as_anon(p_header text default null)
returns void
language plpgsql
as $$
begin
  perform set_config('request.headers',
    case when p_header is null then '{}' else json_build_object('x-compass-job', p_header)::text end, true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('role', 'anon', true);
end;
$$;

create function pg_temp.card(p_signal text, p_dedupe text, p_made timestamptz)
returns bigint
language sql
as $$
  insert into portal.compass_cards
    (signal_id, kind, space, text, why, confidence, evidence_ids, action_op, action_args, expires_at, dedupe, created_at)
  values (p_signal, 'notify', 'life', 'A made-up card text.', 'A made-up why.', 0.7, '{made-up:1}', 'open',
          '{"href": "/life"}', '2026-12-30', p_dedupe, p_made)
  returning id;
$$;

create temp table fx (k text primary key, v uuid) on commit drop;
grant select on fx to authenticated, anon;
insert into fx values
  ('owner', pg_temp.make_user('metrics-owner@example.test')),
  ('mentor', pg_temp.make_user('metrics-mentor@example.test'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner'),
  ((select v from fx where k = 'mentor'), 'mentor', 'Mentor');
insert into portal.mcp_tokens (account_id, client_id, access_hash, access_expires_at, refresh_hash, refresh_expires_at) values
  ((select v from fx where k = 'owner'), 'test', encode(sha256('metrics-live'), 'hex'), now() + interval '1 hour',
   encode(sha256('metrics-live-refresh'), 'hex'), now() + interval '1 day');

-- Given made-up keys: R&D's metrics key, and the Compass job key.
delete from portal.job_keys where scope in ('compass', 'compass-metrics');
insert into portal.job_keys (key_hash, scope, label) values
  (encode(sha256(convert_to('made-up-metrics-key', 'UTF8')), 'hex'), 'compass-metrics', 'R&D counts'),
  (encode(sha256(convert_to('made-up-compass-key', 'UTF8')), 'hex'), 'compass', 'Compass runs');

-- Given cards in the window and one before it, with the owner's answers.
delete from portal.compass_feedback;
delete from portal.compass_cards;
delete from portal.compass_spend;
create temp table c (k text primary key, id bigint) on commit drop;
insert into c values
  ('a1', pg_temp.card('example-signal', 'm:a1', '2026-12-01 09:00+00')),
  ('a2', pg_temp.card('example-signal', 'm:a2', '2026-12-02 09:00+00')),
  ('a3', pg_temp.card('example-signal', 'm:a3', '2026-12-03 09:00+00')),
  ('a4', pg_temp.card('example-signal', 'm:a4', '2026-12-04 09:00+00')),
  ('b1', pg_temp.card('other-signal', 'm:b1', '2026-12-05 09:00+00')),
  ('old', pg_temp.card('example-signal', 'm:old', '2026-10-01 09:00+00'));
update portal.compass_cards set acted_at = now() where id = (select id from c where k = 'a1');
insert into portal.compass_feedback (card_id, outcome, reason) values
  ((select id from c where k = 'a1'), 'acted', null),
  ((select id from c where k = 'a2'), 'snoozed', null),
  ((select id from c where k = 'a2'), 'dismissed', 'bad_timing'),
  ((select id from c where k = 'a3'), 'dismissed', 'not_useful'),
  ((select id from c where k = 'a4'), 'less_like_this', 'made_up_reason'),
  ((select id from c where k = 'old'), 'acted', null);
insert into portal.compass_spend
  (month, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_usd, outcome) values
  ('2026-12-01', 'claude-example', 1, 1, 0, 0, 0.012, 'used'),
  ('2026-12-01', 'claude-example', 1, 1, 0, 0, 0.010, 'dropped'),
  ('2026-12-01', 'claude-example', 1, 1, 0, 0, 0.000, 'failed'),
  ('2026-11-01', 'claude-example', 1, 1, 0, 0, 1.000, 'used');

-- Refused callers
select pg_temp.act_as((select v from fx where k = 'owner'));
select throws_ok($$ select public.compass_metrics(null, '2026-12-08') $$, '42501', null,
  'Given the owner''s session, When it reads the counts, Then it is refused');
select throws_ok($$ select public.compass_metrics('made-up-metrics-key', '2026-12-08') $$, '42501', null,
  'Given the owner''s session sending the key, When it reads the counts, Then it is refused: a session is still that person');
select is(public.compass_metrics_key() ->> 'registered', 'true',
  'Given a registered metrics key, When the owner asks, Then it says so');

select pg_temp.act_as((select v from fx where k = 'mentor'));
select throws_ok($$ select public.compass_metrics('made-up-metrics-key', '2026-12-08') $$, '42501', null,
  'Given another member, When they read the counts, Then it is refused');
select throws_ok($$ select public.compass_metrics_key() $$, '42501', null,
  'Given another member, When they ask whether the key is registered, Then it is refused');
select throws_ok($$ select public.compass_metrics_key_forget() $$, '42501', null,
  'Given another member, When they forget the key, Then it is refused');

select pg_temp.act_as_anon();
select throws_ok($$ select public.compass_metrics('metrics-live', '2026-12-08') $$, '42501', null,
  'Given the connector''s token, When it reads the counts, Then it is refused');
select throws_ok($$ select public.compass_metrics(encode(sha256('metrics-live'), 'hex'), '2026-12-08') $$, '42501', null,
  'Given the connector''s token hash, When it reads the counts, Then it is refused');
select throws_ok($$ select public.compass_metrics('not-the-key', '2026-12-08') $$, '42501', null,
  'Given a wrong key, When the counts are read, Then it is refused');
select throws_ok($$ select public.compass_metrics(null, '2026-12-08') $$, '42501', null,
  'Given no key, When the counts are read, Then it is refused');

select pg_temp.act_as_anon('made-up-compass-key');
select throws_ok($$ select public.compass_metrics('made-up-compass-key', '2026-12-08') $$, '42501', null,
  'Given the Compass job key, in its header and as the key, When the counts are read, Then it is refused');

-- The metrics key
select pg_temp.act_as_anon();
create temp table m on commit drop as select public.compass_metrics('made-up-metrics-key', '2026-12-08', 28) as v;
select is(
  (select v -> 'signals' from m),
  '[{"signal_id": "example-signal", "shown": 4, "acted": 1, "snoozed": 1, "dismissed": 2, "less_like_this": 1,
     "reasons": {"not_useful": 1, "wrong": 0, "bad_timing": 1, "other": 1}},
    {"signal_id": "other-signal", "shown": 1, "acted": 0, "snoozed": 0, "dismissed": 0, "less_like_this": 0,
     "reasons": {"not_useful": 0, "wrong": 0, "bad_timing": 0, "other": 0}}]'::jsonb,
  'Given cards in the window, When the key reads the counts, Then each signal''s counts come back, and a card before the window is left out');
select is(
  (select jsonb_build_object('spend', v -> 'month_spend_usd', 'model', v -> 'month_model_runs', 'code', v -> 'month_code_runs') from m),
  '{"spend": 0.02, "model": 1, "code": 2}'::jsonb,
  'Given this month''s composer calls, When the key reads the counts, Then the month''s spend and runs come back');
select is(
  (select array_agg(k order by k) from m, jsonb_object_keys(v) k),
  array['days', 'month_code_runs', 'month_model_runs', 'month_spend_usd', 'signals'],
  'Given the counts, When their keys are listed, Then nothing else is there');
select ok(
  (select v::text !~ '(made-up card text|made-up why|made-up:1|/life|m:a1|2026-12-0[1-5])' from m),
  'Given the counts, When they are read, Then no card text, why, evidence, action, dedupe or time is in them');
select throws_ok($$ select public.compass_metrics('made-up-metrics-key', '2026-12-08', 400) $$, '22023', null,
  'Given a window over 90 days, When the counts are read, Then it is refused');

reset role;
select ok((select last_used_at is not null from portal.job_keys where scope = 'compass-metrics'),
  'Given the key read the counts, When the key is looked at, Then it says when it last read');

-- The owner stops it.
select pg_temp.act_as((select v from fx where k = 'owner'));
select public.compass_metrics_key_forget();
select is(public.compass_metrics_key() ->> 'registered', 'false',
  'Given the owner forgot the key, When they ask, Then it is not registered');
select pg_temp.act_as_anon();
select throws_ok($$ select public.compass_metrics('made-up-metrics-key', '2026-12-08') $$, '42501', null,
  'Given a forgotten key, When it reads the counts, Then it is refused');

select * from finish();
rollback;
