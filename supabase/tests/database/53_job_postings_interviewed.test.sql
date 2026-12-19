-- Suite: whether a role ever reached interview (20261212100000_job_postings_interviewed.sql)
--
-- The board read says, for each role, whether its history holds an interview or an
-- offer, so Applications can count what came of the applications sent even after a
-- role ends. The access check is unchanged.

begin;
create extension if not exists pgtap with schema extensions;

select plan(5);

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
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create function pg_temp.posting(p_title text)
returns jsonb
language sql
as $$
  select jsonb_build_object('title', p_title, 'company', 'Example Ltd', 'location', 'London', 'location_tier', 'london');
$$;

create temp table fx (k text primary key, v uuid) on commit drop;
create temp table t (k text primary key, v bigint) on commit drop;
grant select on fx to authenticated;
grant select, insert, update on t to authenticated;
insert into fx values
  ('owner', pg_temp.make_user('interviewed-owner@example.test')),
  ('outsider', pg_temp.make_user('interviewed-outsider@example.test'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner');

create function pg_temp.interviewed(p_key text)
returns jsonb
language sql
as $$
  select r -> 'interviewed' from jsonb_array_elements(public.tracker_job_postings()) r
   where (r ->> 'gid')::bigint = (select v from t where k = p_key);
$$;

select pg_temp.act_as((select v from fx where k = 'owner'));

-- Given one role taken to interview and then turned down, and one only ever applied for.
insert into t values ('interviewed', public.tracker_add_job_by_hand(pg_temp.posting('Made-up Rendering Engineer'), '{"stage": "applied"}'::jsonb));
select public.tracker_set_job_tracking((select v from t where k = 'interviewed'), '{"stage": "interview"}'::jsonb);
select public.tracker_set_job_tracking((select v from t where k = 'interviewed'), '{"stage": "rejected"}'::jsonb);
insert into t values ('applied', public.tracker_add_job_by_hand(pg_temp.posting('Made-up Graphics Programmer'), '{"stage": "applied"}'::jsonb));
insert into t values ('offer', public.tracker_add_job_by_hand(pg_temp.posting('Made-up Engine Programmer'), '{"stage": "offer"}'::jsonb));

select is(pg_temp.interviewed('interviewed'), 'true'::jsonb,
  'Given a role moved to interview and then rejected, When the board is read, Then it reached interview');
select is(pg_temp.interviewed('applied'), 'false'::jsonb,
  'Given a role only ever applied for, When the board is read, Then it did not reach interview');
select is(pg_temp.interviewed('offer'), 'true'::jsonb,
  'Given a role that reached an offer, When the board is read, Then it counts as reaching interview');
select is(
  (select r ->> 'stage' from jsonb_array_elements(public.tracker_job_postings()) r where (r ->> 'gid')::bigint = (select v from t where k = 'interviewed')),
  'rejected',
  'Given the new field, When the board is read, Then the stage still reads as before');

select pg_temp.act_as((select v from fx where k = 'outsider'));
select throws_ok($$ select public.tracker_job_postings() $$, '42501', null,
  'Given someone with no access, When they read the board, Then they are refused');

select * from finish();
rollback;
