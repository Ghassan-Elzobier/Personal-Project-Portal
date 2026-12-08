-- Suite: a Compass run reads the Google connection (20261208210000_compass_google_read.sql)
--
-- compass_google_connection() answers only the scheduled run: the Compass job key in a
-- read-only transaction reads the owner's Google connection, so its schedule has the
-- calendar's sessions and events. A session (another member, even sending the key), a
-- caller with no key or a wrong one, the Claude connector's anon call, and the key in a
-- read-write transaction are refused. google_connection() stays session-only.

begin;
create extension if not exists pgtap with schema extensions;

select plan(10);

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

-- The anon key with no session: the scheduled run carries a key, the connector does not.
create function pg_temp.act_as_anon(p_key text)
returns void
language plpgsql
as $$
begin
  perform set_config('request.headers',
    case when p_key is null then '{}' else json_build_object('x-compass-job', p_key)::text end, true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('role', 'anon', true);
end;
$$;

create temp table fx (k text primary key, v uuid) on commit drop;
grant select on fx to authenticated, anon;
insert into fx values
  ('owner', pg_temp.make_user('google-read-owner@example.test')),
  ('mentor', pg_temp.make_user('google-read-mentor@example.test'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner'),
  ((select v from fx where k = 'mentor'), 'mentor', 'Mentor');
-- The job reads as the first owner (the seed may have one already), so that one is "the owner" here.
update fx set v = (select account_id from portal.members where role = 'owner' order by account_id limit 1)
where k = 'owner';

-- Given the owner connected Google (a made-up sealed token) and registered a made-up job key.
insert into portal.google_connections (account_id, refresh_token, google_email)
values ((select v from fx where k = 'owner'), 'made-up-sealed-refresh-token', 'owner@example.test')
on conflict (account_id) do update set refresh_token = excluded.refresh_token, google_email = excluded.google_email;
delete from portal.job_keys where scope = 'compass';
insert into portal.job_keys (key_hash, scope, label)
values (encode(sha256(convert_to('made-up-compass-key', 'UTF8')), 'hex'), 'compass', 'Compass runs');

select ok(
  has_function_privilege('anon', 'public.compass_google_connection()', 'execute')
  and not has_function_privilege('authenticated', 'public.compass_google_connection()', 'execute')
  and not has_function_privilege('anon', 'public.google_connection()', 'execute'),
  'Given the Google reads, When EXECUTE is inspected, Then only the run''s read is open to anon, and the session read is not');

-- The owner's session
select pg_temp.act_as((select v from fx where k = 'owner'));
select is((select google_email from public.google_connection()), 'owner@example.test',
  'Given the owner''s session, When it reads the Google connection, Then the owner''s comes back');

-- Another member
select pg_temp.act_as((select v from fx where k = 'mentor'));
select throws_ok($$ select * from public.compass_google_connection() $$, '42501', null,
  'Given another member, When the run''s read is called, Then it is refused');

-- The key in a read-write transaction can't read as the owner.
select pg_temp.act_as_anon('made-up-compass-key');
select throws_ok($$ select * from public.compass_google_connection() $$, '42501', null,
  'Given the key in a read-write transaction, When the run''s read is called, Then it is refused');
select throws_ok($$ select public.clear_google_connection() $$, '42501', null,
  'Given the job''s anon call, When it clears the connection, Then it is refused: clearing stays session-only');

-- Read-only from here, as a scheduled run reads.
set local transaction_read_only = on;
select pg_temp.act_as_anon(null);
select throws_ok($$ select * from public.compass_google_connection() $$, '42501', null,
  'Given no key (the Claude connector''s anon call carries none), When the run''s read is called, Then it is refused');
select pg_temp.act_as_anon('not-the-key');
select throws_ok($$ select * from public.compass_google_connection() $$, '42501', null,
  'Given a wrong key, When the run''s read is called, Then it is refused');
select pg_temp.act_as_anon('made-up-compass-key');
select is((select google_email from public.compass_google_connection()), 'owner@example.test',
  'Given the key in a read-only transaction, When the run reads the connection, Then the owner''s comes back');
select is((select count(*)::int from public.compass_google_connection()), 1,
  'Given the key in a read-only transaction, When the run reads the connection, Then only the owner''s one row comes back');
select pg_temp.act_as((select v from fx where k = 'mentor'));
select set_config('request.headers', '{"x-compass-job": "made-up-compass-key"}', true);
select throws_ok($$ select * from public.compass_google_connection() $$, '42501', null,
  'Given another member sending the key, When the run''s read is called, Then it is refused: a session is never the run');

select * from finish();
rollback;
