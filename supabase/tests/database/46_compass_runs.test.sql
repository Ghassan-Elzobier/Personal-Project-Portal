-- Suite: Compass's scheduled runs (20261208173000_compass_runs.sql)
--
-- Only the scheduled run, with the Compass job key in its x-compass-job header, stores
-- cards, at most 3 at a time, and a dedupe key stored before is skipped. The owner's
-- session, another member and a caller with no key or a wrong one are refused. The
-- key reads as the owner only inside a read-only transaction, so it can never write
-- the owner's data. Triggers queue an event when the gym session finishes, a study
-- session is logged and Money raises a bill alert; the next run reads and takes them.

begin;
create extension if not exists pgtap with schema extensions;

select plan(26);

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

-- The scheduled run: the anon key, no session, and a key in the x-compass-job header.
create function pg_temp.act_as_job(p_key text)
returns void
language plpgsql
as $$
begin
  perform set_config('request.headers', json_build_object('x-compass-job', p_key)::text, true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('role', 'anon', true);
end;
$$;

create function pg_temp.card(p_dedupe text)
returns jsonb
language sql
as $$
  select jsonb_build_object('signal_id', 'money-look', 'kind', 'review', 'space', 'life',
    'text', 'Have a look in Money?', 'why', 'A made-up reason.', 'confidence', 0.7,
    'evidence_ids', '["bill:1"]'::jsonb, 'action_op', 'open', 'action_args', '{"href": "/life/money"}'::jsonb,
    'expires_at', '2026-12-09', 'dedupe', p_dedupe);
$$;

create temp table fx (k text primary key, v uuid) on commit drop;
grant select on fx to authenticated, anon;
insert into fx values
  ('owner', pg_temp.make_user('runs-owner@example.test')),
  ('mentor', pg_temp.make_user('runs-mentor@example.test'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner'),
  ((select v from fx where k = 'mentor'), 'mentor', 'Mentor');

-- Given the owner registered a made-up Compass job key, in place of any other.
delete from portal.job_keys where scope = 'compass';
insert into portal.job_keys (key_hash, scope, label)
values (encode(sha256(convert_to('made-up-compass-key', 'UTF8')), 'hex'), 'compass', 'Compass runs');

-- Events
delete from portal.compass_events;
insert into portal.gym_sessions (day, workout) values ('2026-12-08', 'A');
select is((select count(*)::int from portal.compass_events), 0,
  'Given a gym session that has started, When it is saved, Then no event is queued');
update portal.gym_sessions set finished_at = now() where day = '2026-12-08';
select is((select subject from portal.compass_events where kind = 'gym-finished'), 'gym:2026-12-08',
  'Given a gym session, When it finishes, Then a gym-finished event is queued');
update portal.gym_sessions set feel = 4 where day = '2026-12-08';
update portal.gym_sessions set finished_at = now() where day = '2026-12-08';
select is((select count(*)::int from portal.compass_events where kind = 'gym-finished'), 1,
  'Given a finished session, When it is changed again, Then no second event is queued');

with t as (insert into portal.tasks (project, name) values ('pmpp', 'A made-up study task') returning gid)
insert into portal.task_comments (task_gid, text) select gid, 'Logged 1h' from t;
select is((select count(*)::int from portal.compass_events where kind = 'study-logged'), 1,
  'Given a study task, When a session is logged on it, Then a study-logged event is queued');

insert into portal.money_alerts (kind, dedupe) values ('missed-bill', 'runs-test:missed'), ('watched', 'runs-test:watched');
select is((select count(*)::int from portal.compass_events where kind = 'bill-alert'), 1,
  'Given a missed-bill alert and a watched one, When Money raises them, Then one bill-alert event is queued');

-- The owner's session
select pg_temp.act_as((select v from fx where k = 'owner'));
select throws_ok(
  $$ select public.compass_store_cards(jsonb_build_array(pg_temp.card('runs:owner'))) $$,
  '42501', null,
  'Given the owner''s own session, When it stores a card, Then it is refused: only the scheduled run stores');
select is(
  jsonb_array_length(public.compass_run_read('2026-12-08') -> 'events'), 3,
  'Given three queued events, When the owner reads the run''s state, Then all three come back');
select is(public.compass_job_registered(encode(sha256(convert_to('made-up-compass-key', 'UTF8')), 'hex')), true,
  'Given a registered key, When the owner asks with its hash, Then it is registered');
select is(public.compass_job_registered(encode(sha256(convert_to('another-key', 'UTF8')), 'hex')), false,
  'Given a registered key, When the owner asks with another hash, Then it is not');

-- Another member
select pg_temp.act_as((select v from fx where k = 'mentor'));
select throws_ok(
  $$ select public.compass_store_cards(jsonb_build_array(pg_temp.card('runs:mentor'))) $$,
  '42501', null,
  'Given another member, When they store a card, Then it is refused');
select throws_ok($$ select public.compass_run_read('2026-12-08') $$, '42501', null,
  'Given another member, When they read the run''s state, Then it is refused');
select throws_ok($$ select public.compass_job_registered('x') $$, '42501', null,
  'Given another member, When they ask whether the key is registered, Then it is refused');

-- A member's session carrying the key is still that member.
select set_config('request.headers', '{"x-compass-job": "made-up-compass-key"}', true);
select throws_ok(
  $$ select public.compass_store_cards(jsonb_build_array(pg_temp.card('runs:mentor-key'))) $$,
  '42501', null,
  'Given another member sending the key, When they store a card, Then it is refused');

-- No key, or the wrong one
select pg_temp.act_as_job('not-the-key');
select throws_ok(
  $$ select public.compass_store_cards(jsonb_build_array(pg_temp.card('runs:wrong'))) $$,
  '42501', null,
  'Given a wrong key, When a card is stored, Then it is refused');
select throws_ok($$ select public.compass_run_read('2026-12-08') $$, '42501', null,
  'Given a wrong key, When the run''s state is read, Then it is refused');

-- The scheduled run, which takes the events up to the study one.
reset role;
create temp table upto on commit drop as
  select max(id) as id from portal.compass_events where kind <> 'bill-alert';
grant select on upto to anon;
select pg_temp.act_as_job('made-up-compass-key');
select throws_ok($$ select public.compass_run_read('2026-12-08') $$, '42501', null,
  'Given the key in a read-write transaction, When the run''s state is read, Then it is refused: the key reads only read-only');
select is(
  public.compass_store_cards(
    jsonb_build_array(pg_temp.card('runs:a'), pg_temp.card('runs:b')),
    (select id from upto)),
  2,
  'Given the key, When the run stores two cards, Then both are stored');
select is(
  public.compass_store_cards(jsonb_build_array(pg_temp.card('runs:a'), pg_temp.card('runs:b'))), 0,
  'Given two stored cards, When the run stores them again, Then they are skipped, not refused');
select throws_ok(
  $$ select public.compass_store_cards(jsonb_build_array(pg_temp.card('runs:1'), pg_temp.card('runs:2'),
       pg_temp.card('runs:3'), pg_temp.card('runs:4'))) $$,
  '22023', null,
  'Given four cards, When the run stores them, Then it is refused: at most 3 a run');
reset role;
select is(
  (select array_agg(kind order by id) from portal.compass_events where taken_at is null), array['bill-alert'],
  'Given events taken up to the study one, When the run stored its cards, Then only the bill alert is left');
select is(
  (select array_agg(evidence_ids[1] || ' ' || (action_args ->> 'href') order by dedupe)
   from portal.compass_cards where dedupe like 'runs:%'),
  array['bill:1 /life/money', 'bill:1 /life/money'],
  'Given two stored cards, When they are read back, Then their evidence and action are kept');
select ok((select last_used_at is not null from portal.job_keys where scope = 'compass'),
  'Given a run stored cards, When the key is looked at, Then it says when it last ran');

-- Read-only from here: what the key may read, and that it can still write nothing.
set local transaction_read_only = on;
select pg_temp.act_as_job('made-up-compass-key');
select is(
  (public.compass_run_read('2026-12-08') -> 'known') @> '[{"dedupe": "runs:a", "open": true}]'::jsonb, true,
  'Given the key in a read-only transaction, When the run''s state is read, Then the stored cards come back, open');
select is(
  jsonb_array_length(public.compass_run_read('2026-12-08') -> 'events'), 1,
  'Given one event left, When the run reads its state, Then only that one comes back');
select lives_ok($$ select public.money_read('2026-12-01') $$,
  'Given the key in a read-only transaction, When Money is read, Then the owner''s read is allowed');
select throws_ok($$ select public.life_log_weight('2026-12-08', 70) $$, '25006', null,
  'Given the key in a read-only transaction, When it tries to change the owner''s data, Then Postgres refuses');

select * from finish();
rollback;
