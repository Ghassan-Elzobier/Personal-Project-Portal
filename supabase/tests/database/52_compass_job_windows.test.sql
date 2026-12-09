-- Suite: Compass's job key reads only while a run is under way (20261209100000_compass_job_windows.sql)
--
-- Each scheduled run opens a window first (compass_job_open), and the job key reads as
-- the owner only within 5 minutes of one opening. Only the run, with the key and no
-- session, opens one; at most 24 open in 24 hours. Until the first window ever opens,
-- the key reads as before, so the deployment still serving keeps working.

begin;
create extension if not exists pgtap with schema extensions;

select plan(14);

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
  perform set_config('request.headers', '{"x-compass-job": "made-up-window-key"}', true);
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
  ('owner', pg_temp.make_user('windows-owner@example.test')),
  ('mentor', pg_temp.make_user('windows-mentor@example.test'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner'),
  ((select v from fx where k = 'mentor'), 'mentor', 'Mentor');

-- Given the owner registered a made-up Compass job key, and no window has ever opened.
delete from portal.job_keys where scope = 'compass';
insert into portal.job_keys (key_hash, scope, label)
values (encode(sha256(convert_to('made-up-window-key', 'UTF8')), 'hex'), 'compass', 'Compass runs');
delete from portal.compass_job_windows;

-- Before any window: the key reads as before (expand, then contract).
savepoint before_any;
set local transaction_read_only = on;
select pg_temp.act_as_job('made-up-window-key');
select lives_ok($$ select public.compass_run_read('2026-12-09') $$,
  'Given no window has ever opened, When the key reads read-only, Then it reads as before, for the deployment still serving');
rollback to savepoint before_any;

-- Given only an old window, from 40 days ago.
reset role;
insert into portal.compass_job_windows (opened_at) values (now() - interval '40 days');
savepoint old_window;
set local transaction_read_only = on;
select pg_temp.act_as_job('made-up-window-key');
select throws_ok($$ select public.compass_run_read('2026-12-09') $$, '42501', null,
  'Given a window once opened but none in the last 5 minutes, When the key reads read-only, Then it is refused');
select throws_ok($$ select public.money_read('2026-12-01') $$, '42501', null,
  'Given no window in the last 5 minutes, When the key reads Money, Then it is refused');
rollback to savepoint old_window;

-- Who may open a window
select pg_temp.act_as_job('not-the-key');
select throws_ok($$ select public.compass_job_open() $$, '42501', null,
  'Given a wrong key, When a window is opened, Then it is refused');
select pg_temp.act_as((select v from fx where k = 'owner'));
select throws_ok($$ select public.compass_job_open() $$, '42501', null,
  'Given the owner''s own session sending the key, When a window is opened, Then it is refused: only the run opens one');
select pg_temp.act_as((select v from fx where k = 'mentor'));
select throws_ok($$ select public.compass_job_open() $$, '42501', null,
  'Given another member sending the key, When a window is opened, Then it is refused');

-- The run opens one.
select pg_temp.act_as_job('made-up-window-key');
select is(public.compass_job_open(), true,
  'Given the key and no session, When the run opens a window, Then it opens');
reset role;
select is((select count(*)::int from portal.compass_job_windows), 1,
  'Given a 40-day-old window, When a new one opens, Then the old one is forgotten and the new one kept');
select ok((select last_used_at is not null from portal.job_keys where scope = 'compass'),
  'Given a window opened, When the key is looked at, Then it says when it was last used');

savepoint fresh_window;
set local transaction_read_only = on;
select pg_temp.act_as_job('made-up-window-key');
select lives_ok($$ select public.compass_run_read('2026-12-09') $$,
  'Given a window opened just now, When the key reads read-only, Then the read is allowed');
select lives_ok($$ select public.money_read('2026-12-01') $$,
  'Given a window opened just now, When the key reads Money read-only, Then the owner''s read is allowed');
rollback to savepoint fresh_window;

-- The window lasts 5 minutes.
reset role;
update portal.compass_job_windows set opened_at = now() - interval '6 minutes';
savepoint stale_window;
set local transaction_read_only = on;
select pg_temp.act_as_job('made-up-window-key');
select throws_ok($$ select public.compass_run_read('2026-12-09') $$, '42501', null,
  'Given the only window opened 6 minutes ago, When the key reads read-only, Then it is refused');
rollback to savepoint stale_window;

-- At most 24 in 24 hours: with 24 opened today, the 25th is refused.
reset role;
insert into portal.compass_job_windows (opened_at)
select now() - make_interval(mins => 10 * g) from generate_series(1, 23) g;
select pg_temp.act_as_job('made-up-window-key');
select is(public.compass_job_open(), false,
  'Given 24 windows opened in the last 24 hours, When the run opens a 25th, Then it is refused');
reset role;
select is((select count(*)::int from portal.compass_job_windows), 24,
  'Given a refused open, When the windows are counted, Then none was added');

select * from finish();
rollback;
