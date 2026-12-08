-- Suite: Compass's spend on the Claude API (20261208190000_compass_spend.sql)
--
-- Only the scheduled run, with the Compass job key in its x-compass-job header and no
-- session, records a call's tokens and cost. The month's total is read by the owner's
-- session or by the key inside a read-only transaction; another member, a wrong key
-- and the key in a read-write transaction are refused. The table itself is closed.

begin;
create extension if not exists pgtap with schema extensions;

select plan(15);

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

create temp table fx (k text primary key, v uuid) on commit drop;
grant select on fx to authenticated, anon;
insert into fx values
  ('owner', pg_temp.make_user('spend-owner@example.test')),
  ('mentor', pg_temp.make_user('spend-mentor@example.test'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner'),
  ((select v from fx where k = 'mentor'), 'mentor', 'Mentor');

-- Given the owner registered a made-up Compass job key, and no spend yet.
delete from portal.job_keys where scope = 'compass';
insert into portal.job_keys (key_hash, scope, label)
values (encode(sha256(convert_to('made-up-compass-key', 'UTF8')), 'hex'), 'compass', 'Compass runs');
delete from portal.compass_spend;

-- The scheduled run
select pg_temp.act_as_job('made-up-compass-key');
select is(
  public.compass_record_spend('2026-12-01', 'claude-sonnet-5-5', 1500, 400, 0, 900, 0.00709, 'used'), 0.00709,
  'Given the key, When the run records a call, Then the month''s total comes back');
select is(
  public.compass_record_spend('2026-12-01', 'claude-haiku-5-5', 800, 100, 600, 0, 0.000205, 'dropped'), 0.007295,
  'Given a dropped answer, When the run records its call, Then it counts toward the month too');
select is(
  public.compass_record_spend('2026-11-01', 'claude-sonnet-5-5', 0, 0, 0, 0, 19.5, 'failed'), 19.5,
  'Given another month, When a call is recorded in it, Then that month''s total is its own');
select throws_ok(
  $$ select public.compass_record_spend('2026-12-08', 'claude-sonnet-5-5', 1, 1, 0, 0, 0.01, 'used') $$,
  '22023', null,
  'Given a day that is not the first, When it is recorded as the month, Then it is refused');
select throws_ok(
  $$ select public.compass_record_spend('2026-12-01', 'claude-sonnet-5-5', -1, 1, 0, 0, 0.01, 'used') $$,
  '23514', null,
  'Given negative tokens, When they are recorded, Then the table refuses them');
select throws_ok($$ select public.compass_spend_month('2026-12-01') $$, '42501', null,
  'Given the key in a read-write transaction, When the month''s total is read, Then it is refused: the key reads only read-only');
select throws_ok($$ select count(*) from portal.compass_spend $$, '42501', null,
  'Given the key, When the table itself is read, Then it is closed');

-- A wrong key
select pg_temp.act_as_job('not-the-key');
select throws_ok(
  $$ select public.compass_record_spend('2026-12-01', 'claude-sonnet-5-5', 1, 1, 0, 0, 0.01, 'used') $$,
  '42501', null,
  'Given a wrong key, When a call is recorded, Then it is refused');

-- The owner's session
select pg_temp.act_as((select v from fx where k = 'owner'));
select is(public.compass_spend_month('2026-12-01'), 0.007295,
  'Given two calls this month, When the owner reads the total, Then both are counted');
select is(public.compass_spend_month('2027-01-01'), 0::numeric,
  'Given a new month, When its total is read, Then it starts at nothing');
select throws_ok(
  $$ select public.compass_record_spend('2026-12-01', 'claude-sonnet-5-5', 1, 1, 0, 0, 0.01, 'used') $$,
  '42501', null,
  'Given the owner''s own session, When it records a call, Then it is refused: only the scheduled run records');

-- Another member, with or without the key
select pg_temp.act_as((select v from fx where k = 'mentor'));
select throws_ok($$ select public.compass_spend_month('2026-12-01') $$, '42501', null,
  'Given another member, When they read the total, Then it is refused');
select set_config('request.headers', '{"x-compass-job": "made-up-compass-key"}', true);
select throws_ok(
  $$ select public.compass_record_spend('2026-12-01', 'claude-sonnet-5-5', 1, 1, 0, 0, 0.01, 'used') $$,
  '42501', null,
  'Given another member sending the key, When they record a call, Then it is refused');

-- Read-only: the key reads the total, and can record nothing.
reset role;
set local transaction_read_only = on;
select pg_temp.act_as_job('made-up-compass-key');
select is(public.compass_spend_month('2026-11-01'), 19.5,
  'Given the key in a read-only transaction, When the run reads the month''s total, Then it comes back');
select throws_ok(
  $$ select public.compass_record_spend('2026-11-01', 'claude-haiku-5-5', 1, 1, 0, 0, 0.01, 'used') $$,
  '25006', null,
  'Given the key in a read-only transaction, When it records, Then Postgres refuses the write');

select * from finish();
rollback;
