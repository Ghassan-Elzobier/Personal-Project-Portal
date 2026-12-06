-- Suite: study review dates follow the portal's day
--
-- A stuck or hinted exercise, and a tutor session's recall cards, are due a number
-- of days after the day the page passes (the portal's clock, in the owner's time
-- zone), never after the database's own date. The old versions, with no day, still
-- work for the code deployed while this ships. Only the owner writes either.

begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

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

-- The due day of this suite's card with the given prompt, as the owner's snapshot shows it.
create function pg_temp.due(p_prompt text)
returns date
language sql
as $$
  select (r ->> 'due_on')::date from jsonb_array_elements(public.tracker_study_snapshot() -> 'reviews') r
   where r ->> 'prompt' = p_prompt;
$$;

create temp table fx (k text primary key, v text) on commit drop;
grant select, insert, update on fx to authenticated, anon;
insert into fx values ('owner', pg_temp.make_user('portal-day-owner@test.local')::text);
insert into portal.members (account_id, role, display_name) values
  ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');

-- A unit to study: a task in a project, made as the table owner.
insert into portal.sections (project, name) values ('pmpp', 'Portal day test');
insert into portal.tasks (project, section_gid, ref, name)
  select 'pmpp', gid, 'portal-day-test', 'A unit for the portal day test' from portal.sections where name = 'Portal day test';
insert into fx select 'task', gid::text from portal.tasks where ref = 'portal-day-test';

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));

-- Exercises
select public.tracker_set_exercise((select v::bigint from fx where k = 'task'), 1, 'stuck', '2026-07-06'::date);
select is(pg_temp.due('Redo exercise 1 from a blank page.'), '2026-07-07'::date,
  'Given the page''s day is 6 July, When an exercise is marked stuck, Then its review is due on 7 July');

select public.tracker_set_exercise((select v::bigint from fx where k = 'task'), 2, 'hint', '2026-07-06'::date);
select is(pg_temp.due('Redo exercise 2 from a blank page.'), '2026-07-08'::date,
  'When an exercise is marked hint, Then its review is due on 8 July');

select public.tracker_set_exercise((select v::bigint from fx where k = 'task'), 3, 'stuck');
select is(pg_temp.due('Redo exercise 3 from a blank page.'), current_date + 1,
  'Given the code still deployed passes no day, When it marks an exercise stuck, Then it is due as before');

-- Tutor sessions
insert into fx values ('s1', (select public.tutor_start_session('teach', (select v::bigint from fx where k = 'task'), 'Tiling a matrix multiply')::text));
select is(
  public.tutor_end_session((select v::bigint from fx where k = 's1'), 'done', 'Tiling clicked.',
    '[{"prompt": "Why does a tile cut global reads?", "days": 3}]'::jsonb, '2026-07-06'::date),
  1,
  'Given the page''s day is 6 July, When a session ends with a three-day review, Then the card is added');
select is(pg_temp.due('Why does a tile cut global reads?'), '2026-07-09'::date,
  'and it is due on 9 July');

insert into fx values ('s2', (select public.tutor_start_session('teach', (select v::bigint from fx where k = 'task'), 'Tiling again')::text));
select is(
  public.tutor_end_session((select v::bigint from fx where k = 's2'), 'done', '',
    '[{"prompt": "What limits a tiled kernel?", "days": 2}]'::jsonb),
  1,
  'Given the code still deployed passes no day, When a session ends, Then its card is added');
select is(pg_temp.due('What limits a tiled kernel?'), current_date + 2,
  'and it is due as before');

-- Who gets in
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok(
  format($$select public.tracker_set_exercise(%s, 4, 'stuck', '2026-07-06'::date)$$, (select v from fx where k = 'task')),
  '42501', null, 'anon marks no exercise');

select * from finish();
rollback;
