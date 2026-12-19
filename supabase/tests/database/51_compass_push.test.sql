-- Suite: Compass's web push (20261208230000_compass_push.sql)
--
-- Only the owner's session sets up keys, saves a subscription and turns push off.
-- The Compass job key reads them only in a read-only transaction, claims a push
-- (one a card, at most 2 a day) and drops a gone subscription, with no session. A
-- mentor, the connector and a wrong key are refused. Push switches are counted in
-- compass_metrics when asked for, and only then.

begin;
create extension if not exists pgtap with schema extensions;

select plan(38);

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

create temp table fx (k text primary key, v uuid) on commit drop;
grant select on fx to authenticated, anon;
insert into fx values
  ('owner', pg_temp.make_user('push-owner@example.test')),
  ('mentor', pg_temp.make_user('push-mentor@example.test'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner'),
  ((select v from fx where k = 'mentor'), 'mentor', 'Mentor');
-- Seeded owners go, so the made-up owner is the one the job reads as.
delete from portal.members where role = 'owner' and account_id <> (select v from fx where k = 'owner');
insert into portal.mcp_tokens (account_id, client_id, access_hash, access_expires_at, refresh_hash, refresh_expires_at) values
  ((select v from fx where k = 'owner'), 'test', encode(sha256('push-live'), 'hex'), now() + interval '1 hour',
   encode(sha256('push-live-refresh'), 'hex'), now() + interval '1 day');

delete from portal.job_keys where scope in ('compass', 'compass-metrics');
insert into portal.job_keys (key_hash, scope, label) values
  (encode(sha256(convert_to('made-up-compass-key', 'UTF8')), 'hex'), 'compass', 'Compass runs'),
  (encode(sha256(convert_to('made-up-metrics-key', 'UTF8')), 'hex'), 'compass-metrics', 'R&D counts');
delete from portal.compass_push_subscriptions;
delete from portal.compass_push_keys;
delete from portal.compass_pushes;
delete from portal.compass_push_switches;

-- Made-up keys and subscription values, shaped like the real ones.
create temp table v (k text primary key, s text) on commit drop;
grant select on v to authenticated, anon;
insert into v values
  ('public', repeat('B', 87)),
  ('public2', repeat('C', 87)),
  ('sealed', 'v1.made-up-iv.made-up-tag.made-up-sealed-private'),
  ('endpoint', 'https://push.example.test/send/made-up-endpoint'),
  ('p256dh', repeat('P', 87)),
  ('auth', repeat('A', 22));

-- A mentor is refused everything.
select pg_temp.act_as((select v from fx where k = 'mentor'));
select throws_ok($$ select public.compass_push_read('2026-12-08') $$, '42501', null,
  'Given a mentor, When they read push, Then it is refused');
select throws_ok($$ select public.compass_push_keys_set((select s from v where k = 'public'), (select s from v where k = 'sealed')) $$,
  '42501', null, 'Given a mentor, When they set push keys, Then it is refused');
select throws_ok($$ select public.compass_push_subscribe((select s from v where k = 'endpoint'),
  (select s from v where k = 'p256dh'), (select s from v where k = 'auth')) $$,
  '42501', null, 'Given a mentor, When they save a subscription, Then it is refused');
select throws_ok($$ select public.compass_push_unsubscribe() $$, '42501', null,
  'Given a mentor, When they turn push off, Then it is refused');

-- The owner: no subscription before the keys, then keys, a subscription, and its read.
select pg_temp.act_as((select v from fx where k = 'owner'));
select throws_ok($$ select public.compass_push_subscribe((select s from v where k = 'endpoint'),
  (select s from v where k = 'p256dh'), (select s from v where k = 'auth')) $$,
  '22023', null, 'Given no key pair yet, When the owner saves a subscription, Then it is refused');
select lives_ok($$ select public.compass_push_keys_set((select s from v where k = 'public'), (select s from v where k = 'sealed')) $$,
  'Given the owner, When they set the key pair, Then it is kept');
select lives_ok($$ select public.compass_push_subscribe((select s from v where k = 'endpoint'),
  (select s from v where k = 'p256dh'), (select s from v where k = 'auth')) $$,
  'Given the key pair, When the owner saves a subscription, Then it is kept');
select lives_ok($$ select public.compass_push_subscribe((select s from v where k = 'endpoint'),
  (select s from v where k = 'p256dh'), (select s from v where k = 'auth')) $$,
  'Given the same subscription again, When the owner saves it, Then it is kept once, not refused');
select throws_ok($$ select public.compass_push_subscribe('http://push.example.test/plain',
  (select s from v where k = 'p256dh'), (select s from v where k = 'auth')) $$,
  '23514', null, 'Given an endpoint that is not https, When the owner saves it, Then it is refused');
select is(
  (select jsonb_array_length(public.compass_push_read('2026-12-08') -> 'subscriptions')), 1,
  'Given one subscription saved twice, When the owner reads push, Then there is one');
select is(public.compass_push_read('2026-12-08') ->> 'public_key', (select s from v where k = 'public'),
  'Given the key pair, When the owner reads push, Then the public key comes back');
select throws_ok($$ select public.compass_push_claim('push:1', 'bill', '2026-12-08') $$, '42501', null,
  'Given the owner''s session, When it claims a push, Then it is refused: only the run sends');
select throws_ok($$ select public.compass_push_gone((select s from v where k = 'endpoint')) $$, '42501', null,
  'Given the owner''s session, When it drops a subscription as gone, Then it is refused');

-- The connector, a wrong key, and the job key outside a read-only transaction.
select pg_temp.act_as_anon();
select throws_ok($$ select public.compass_push_read('2026-12-08') $$, '42501', null,
  'Given the connector (no session, no job key), When it reads push, Then it is refused');
select throws_ok($$ select public.compass_push_subscribe((select s from v where k = 'endpoint'),
  (select s from v where k = 'p256dh'), (select s from v where k = 'auth')) $$, '42501', null,
  'Given no session, When a subscription is saved, Then it is refused');
select throws_ok($$ select public.compass_push_unsubscribe() $$, '42501', null,
  'Given no session, When push is turned off, Then it is refused');
select throws_ok($$ select public.compass_push_claim('push:1', 'bill', '2026-12-08') $$, '42501', null,
  'Given no job key, When a push is claimed, Then it is refused');
select pg_temp.act_as_anon('not-the-key');
select throws_ok($$ select public.compass_push_read('2026-12-08') $$, '42501', null,
  'Given a wrong key, When push is read, Then it is refused');
select throws_ok($$ select public.compass_push_gone((select s from v where k = 'endpoint')) $$, '42501', null,
  'Given a wrong key, When a subscription is dropped, Then it is refused');
select pg_temp.act_as_anon('made-up-compass-key');
select throws_ok($$ select public.compass_push_read('2026-12-08') $$, '42501', null,
  'Given the job key in a read-write transaction, When push is read, Then it is refused: it reads only read-only');
select throws_ok($$ select public.compass_push_keys_set((select s from v where k = 'public2'), (select s from v where k = 'sealed')) $$,
  '42501', null, 'Given the job key, When it sets push keys, Then it is refused');
select throws_ok($$ select public.compass_push_subscribe('https://push.example.test/send/other',
  (select s from v where k = 'p256dh'), (select s from v where k = 'auth')) $$, '42501', null,
  'Given the job key, When it saves a subscription, Then it is refused');

-- The run claims pushes: one a card, at most two a day.
select is(public.compass_push_claim('push:1', 'bill', '2026-12-08'), true,
  'Given no push today, When the run claims one, Then it may send');
select is(public.compass_push_claim('push:1', 'bill', '2026-12-08'), false,
  'Given that card pushed, When the run claims it again, Then it may not: never a repeat');
select is(public.compass_push_claim('push:2', 'food', '2026-12-08'), true,
  'Given one push today, When the run claims another, Then it may send');
select is(public.compass_push_claim('push:3', 'food', '2026-12-08'), false,
  'Given two pushes today, When the run claims a third, Then it may not: at most two a day');
select is(public.compass_push_claim('push:3', 'food', '2026-12-09'), true,
  'Given a new day, When the run claims a push, Then it may send');
select throws_ok($$ select public.compass_push_claim('push:4', 'study', '2026-12-09') $$, '23514', null,
  'Given a kind that never pushes, When the run claims it, Then it is refused');

-- A gone subscription is dropped, and that is not an opt-out.
select pg_temp.act_as_anon('made-up-compass-key');
select lives_ok($$ select public.compass_push_gone((select s from v where k = 'endpoint')) $$,
  'Given the push service said gone, When the run drops the subscription, Then it is dropped');
reset role;
select is((select count(*)::int from portal.compass_push_subscriptions), 0,
  'Given a dropped subscription, When the subscriptions are counted, Then none is left');
select is((select count(*)::int from portal.compass_push_switches where turned = 'off'), 0,
  'Given a dropped subscription, When opt-outs are counted, Then it is not one');

-- The owner turns it on again, then off: one opt-out, and nothing left.
select pg_temp.act_as((select v from fx where k = 'owner'));
select public.compass_push_subscribe((select s from v where k = 'endpoint'), (select s from v where k = 'p256dh'),
  (select s from v where k = 'auth'));
select lives_ok($$ select public.compass_push_unsubscribe() $$,
  'Given push on, When the owner turns it off, Then it saves');
select public.compass_push_unsubscribe();
select is(jsonb_array_length(public.compass_push_read('2026-12-08') -> 'subscriptions'), 0,
  'Given push turned off, When the owner reads push, Then no subscription is kept');

-- New keys forget old subscriptions.
select public.compass_push_subscribe((select s from v where k = 'endpoint'), (select s from v where k = 'p256dh'),
  (select s from v where k = 'auth'));
select public.compass_push_keys_set((select s from v where k = 'public2'), (select s from v where k = 'sealed'));
select is(jsonb_array_length(public.compass_push_read('2026-12-08') -> 'subscriptions'), 0,
  'Given a new key pair, When the owner reads push, Then subscriptions made with the old one are gone');

-- Metrics: push counts only when asked for, counts only.
-- The switches above were stamped with the real now(); pin them inside the
-- window read below, so the test doesn't depend on the day it runs.
reset role;
update portal.compass_push_switches set at = '2026-12-09 12:00:00+00';
select pg_temp.act_as_anon();
select is(
  public.compass_metrics('made-up-metrics-key', '2026-12-09', 28, true) -> 'push',
  '{"turned_on": 3, "turned_off": 1, "sent": 3}'::jsonb,
  'Given push turned on three times, off once (twice tapped) and three pushes, When the counts are read with push, Then they come back');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.compass_metrics('made-up-metrics-key', '2026-12-09')) k),
  array['days', 'month_code_runs', 'month_model_runs', 'month_spend_usd', 'signals'],
  'Given the counts read as before, When their keys are listed, Then push is not among them');

-- Read-only, last (a transaction cannot go back to read-write): the owner turns push on
-- again, and the run reads the subscription and what was sent.
select pg_temp.act_as((select v from fx where k = 'owner'));
select public.compass_push_subscribe((select s from v where k = 'endpoint'), (select s from v where k = 'p256dh'),
  (select s from v where k = 'auth'));
reset role;
-- Read-only: the run reads the subscriptions and what was sent.
set local transaction_read_only = on;
select pg_temp.act_as_anon('made-up-compass-key');
select is(
  (select jsonb_build_object('subs', jsonb_array_length(r -> 'subscriptions'), 'today', r -> 'sent_today',
     'sealed', r ->> 'sealed_private')
   from (select public.compass_push_read('2026-12-08') r) x),
  jsonb_build_object('subs', 1, 'today', 2, 'sealed', (select s from v where k = 'sealed')),
  'Given the job key in a read-only transaction, When push is read, Then the subscription, sealed key and today''s pushes come back');
select is(
  (select array_agg(d order by d) from jsonb_array_elements_text(public.compass_push_read('2026-12-09') -> 'sent') d),
  array['push:1', 'push:2', 'push:3'],
  'Given pushes sent, When the run reads push, Then their cards come back, so none is pushed twice');


select * from finish();
rollback;
