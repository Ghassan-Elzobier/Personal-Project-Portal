-- Suite: Compass's memory, watches and nightly batches (20261208200000_compass_memory.sql)
--
-- Only the scheduled job, with the Compass job key in its x-compass-job header and no
-- session, records a batch and stores memory. The owner's session reads, edits and
-- deletes facts and sets watches; a deleted fact never comes back from the same key,
-- and the owner's words survive the next reflection. A batch still out counts in the
-- month's spend until it is collected. A mentor, a wrong key and the owner's session
-- writing as the job are refused; the tables themselves are closed.

begin;
create extension if not exists pgtap with schema extensions;

select plan(30);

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

create temp table fx (k text primary key, v uuid) on commit drop;
grant select on fx to authenticated, anon;
insert into fx values
  ('owner', pg_temp.make_user('memory-owner@example.test')),
  ('mentor', pg_temp.make_user('memory-mentor@example.test'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner'),
  ((select v from fx where k = 'mentor'), 'mentor', 'Mentor');

-- Given a made-up job key, no memory, no batches, no spend, and one answered card.
delete from portal.job_keys where scope = 'compass';
insert into portal.job_keys (key_hash, scope, label)
values (encode(sha256(convert_to('made-up-compass-key', 'UTF8')), 'hex'), 'compass', 'Compass runs');
delete from portal.compass_memory;
delete from portal.compass_memory_tombstones;
delete from portal.compass_watches;
delete from portal.compass_batches;
delete from portal.compass_spend;
delete from portal.compass_cards;
insert into portal.compass_cards (signal_id, kind, space, text, why, confidence, expires_at, dedupe)
values ('recall-due', 'notify', 'work', 'A made-up card.', 'Made up.', 0.5, '2026-12-20', 'memory-test:1');
insert into portal.compass_feedback (card_id, outcome, at)
select id, 'dismissed', '2026-12-06T10:00:00Z' from portal.compass_cards where dedupe = 'memory-test:1';

create temp table ids (k text primary key, v bigint) on commit drop;
grant select, insert, update on ids to authenticated, anon;

-- The nightly job
select pg_temp.act_as_job('made-up-compass-key');
insert into ids values ('batch', public.compass_batch_submitted(
  'msgbatch_madeup1', '2026-12-07', '2026-12-01', 'claude-sonnet-5-5', 0.05, 10, '{}'));
select ok((select v from ids where k = 'batch') is not null,
  'Given the key, When the job records a batch it sent, Then it is kept');
select throws_ok(
  $$ select public.compass_batch_submitted('not-a-batch', '2026-12-07', '2026-12-01', 'claude-sonnet-5-5', 0.05, 10) $$,
  '23514', null,
  'Given an id that is not a batch''s, When it is recorded, Then the table refuses it');
select throws_ok($$ select public.compass_spend_month('2026-12-01') $$, '42501', null,
  'Given the key in a read-write transaction, When the month''s spend is read, Then it is refused');
select throws_ok($$ select count(*) from portal.compass_memory $$, '42501', null,
  'Given the key, When the memory table itself is read, Then it is closed');

-- The owner sees the reservation while the batch is out.
select pg_temp.act_as((select v from fx where k = 'owner'));
select is(public.compass_spend_month('2026-12-01'), 0.05::numeric,
  'Given a batch still out, When the owner reads the month''s spend, Then its reservation counts');
select is(jsonb_array_length(public.compass_reflect_read('2026-12-08')->'feedback'), 1,
  'Given an answer this week, When the reflection''s input is read, Then it is there');
select ok(not (public.compass_reflect_read('2026-12-08')->'feedback'->0 ? 'text'),
  'Given an answered card, When the reflection reads it, Then it gets the signal and not the card''s words');
select throws_ok(
  $$ select public.compass_batch_collected((select v from ids where k = 'batch'), '2026-12-08', '[]', '[]') $$,
  '42501', null,
  'Given the owner''s own session, When it stores memory, Then it is refused: only the job stores');

-- Collecting: facts stored, spend recorded, reservation gone.
select pg_temp.act_as_job('made-up-compass-key');
select is(public.compass_batch_collected((select v from ids where k = 'batch'), '2026-12-08',
  '[{"evidence_key": "recall-due:skips:sunday", "fact": "Often leaves recall reviews on Sundays.", "source": "From 2 of your answers, 29 Nov to 6 Dec.", "expires_on": "2027-02-06"},
    {"evidence_key": "gym-lighter-week:takes:any", "fact": "Usually takes a lighter gym week when offered.", "source": "From 3 of your answers.", "expires_on": "2027-02-06"}]',
  '[{"input_tokens": 900, "output_tokens": 200, "cache_write_tokens": 0, "cache_read_tokens": 0, "cost_usd": 0.0019, "outcome": "used"}]'),
  2, 'Given a finished batch, When the job collects it, Then its facts are stored');
select is(public.compass_batch_collected((select v from ids where k = 'batch'), '2026-12-08', '[]', '[]'), null::integer,
  'Given a batch already collected, When it is collected again, Then nothing changes');
select throws_ok(
  $$ select public.compass_batch_collected((select v from ids where k = 'batch'), '2026-12-08',
       '[{},{},{},{},{},{}]', '[]') $$,
  '22023', null,
  'Given more than 5 facts, When they are stored, Then it is refused');

select pg_temp.act_as((select v from fx where k = 'owner'));
select is(public.compass_spend_month('2026-12-01'), 0.0019::numeric,
  'Given the batch collected, When the month''s spend is read, Then its real cost replaces the reservation');
select is(jsonb_array_length(public.compass_memory_read('2026-12-08')->'facts'), 2,
  'Given two facts, When the owner reads the memory, Then both are listed');
select is(public.compass_memory_read('2026-12-08')->'facts'->0->>'source', 'From 3 of your answers.',
  'Given a fact, When it is read, Then it shows where it came from');

-- Editing and deleting
insert into ids select f->>'evidence_key', (f->>'id')::bigint
from jsonb_array_elements(public.compass_memory_read('2026-12-08')->'facts') f;
update ids set k = 'recall' where k = 'recall-due:skips:sunday';
update ids set k = 'gym' where k = 'gym-lighter-week:takes:any';
select ok(public.compass_memory_edit((select v from ids where k = 'gym'), 'Likes a lighter week now and then.'),
  'Given a fact, When the owner edits it, Then it saves');
select throws_ok($$ select public.compass_memory_edit((select v from ids where k = 'gym'), '   ') $$, '22023', null,
  'Given empty words, When the owner saves them, Then it is refused');
select ok(public.compass_memory_delete((select v from ids where k = 'recall')),
  'Given a fact, When the owner deletes it, Then it is gone');
select ok(not public.compass_memory_delete((select v from ids where k = 'recall')),
  'Given a deleted fact, When it is deleted again, Then nothing happens');

-- The next reflection brings back neither the deleted fact nor the old words.
select pg_temp.act_as_job('made-up-compass-key');
insert into ids values ('batch2', public.compass_batch_submitted(
  'msgbatch_madeup2', '2026-12-08', '2026-12-01', 'claude-sonnet-5-5', 0.05, 11, '{}'));
select is(public.compass_batch_collected((select v from ids where k = 'batch2'), '2026-12-09',
  '[{"evidence_key": "recall-due:skips:sunday", "fact": "Often leaves recall reviews on Sundays.", "source": "From 3 of your answers.", "expires_on": "2027-02-07"},
    {"evidence_key": "gym-lighter-week:takes:any", "fact": "Takes a lighter gym week when offered.", "source": "From 4 of your answers.", "expires_on": "2027-02-07"}]',
  '[]'), 1, 'Given a tombstoned key, When the reflection offers it again, Then it is skipped');

select pg_temp.act_as((select v from fx where k = 'owner'));
select is((public.compass_memory_read('2026-12-09')->'facts')::jsonb #>> '{0,fact}', 'Likes a lighter week now and then.',
  'Given an edited fact, When the reflection renews it, Then the owner''s words stay');
select is((public.compass_memory_read('2026-12-09')->'facts')::jsonb #>> '{0,expires_on}', '2027-02-07',
  'Given an edited fact, When the reflection renews it, Then it is kept for longer');
select is(jsonb_array_length(public.compass_memory_read('2026-12-09')->'facts'), 1,
  'Given a deleted fact, When the memory is read, Then it stays deleted');

-- Watches
select lives_ok($$ select public.compass_watch_set('protein-low', 3) $$,
  'Given the owner, When they set a watch from the list, Then it saves');
select lives_ok($$ select public.compass_watch_set('protein-low', 4) $$,
  'Given a watch, When the owner changes its number, Then it saves');
select is(public.compass_memory_read('2026-12-09')->'watches', '[{"kind": "protein-low", "threshold": 4}]'::jsonb,
  'Given a watch, When the memory is read, Then it shows with its number');
select throws_ok($$ select public.compass_watch_set('anything-goes', 3) $$, '23514', null,
  'Given a watch not on the list, When it is set, Then it is refused');

-- A mentor, a wrong key
select pg_temp.act_as((select v from fx where k = 'mentor'));
select throws_ok($$ select public.compass_memory_read('2026-12-09') $$, '42501', null,
  'Given a mentor, When they read Compass''s memory, Then it is refused');
select throws_ok($$ select public.compass_memory_delete((select v from ids where k = 'gym')) $$, '42501', null,
  'Given a mentor, When they delete a fact, Then it is refused');
select pg_temp.act_as_job('not-the-key');
select throws_ok(
  $$ select public.compass_batch_submitted('msgbatch_madeup3', '2026-12-08', '2026-12-01', 'claude-sonnet-5-5', 0.05, 11) $$,
  '42501', null,
  'Given a wrong key, When a batch is recorded, Then it is refused');

-- Read-only: the job reads the memory for a run.
reset role;
set local transaction_read_only = on;
select pg_temp.act_as_job('made-up-compass-key');
select is(jsonb_array_length(public.compass_memory_read('2026-12-09')->'watches'), 1,
  'Given the key in a read-only transaction, When a run reads the memory, Then the watches come back');

select * from finish();
rollback;
