-- Suite: Money, part 15: a goal left out is left out of everything
--
-- The budget carries the owner's tick, so the page, Today, the engine and Claude all
-- read it from one place: a goal the owner unticked comes with in_charts false, and a
-- goal ticked back reads as before.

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

create temp table fx (k text primary key, v text) on commit drop;
grant select, insert on fx to authenticated;
insert into fx values ('owner', pg_temp.make_user('money-left-out-owner@test.local')::text);
insert into portal.members (account_id, role, display_name) values ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');

delete from portal.money_goals;
select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
insert into fx values ('bike', public.money_save_goal('{"name": "Example bike", "kind": "saving", "target_pence": 50000}'::jsonb)::text);

select ok(not (public.money_budget('2026-11-01', '2026-11-16')->'goals'->0 ? 'in_charts'),
  'Given a goal that is in, when the budget is read, then it carries no tick and reads as before');

select public.money_set_chart_goal((select v::bigint from fx where k = 'bike'), false);
select is(public.money_budget('2026-11-01', '2026-11-16')->'goals'->0->'in_charts', 'false'::jsonb,
  'Given the owner unticks a goal, when the budget is read, then the goal says it is left out');
select is(public.money_budget('2026-11-01', '2026-11-16')->'goals'->0->>'status', 'active',
  'Given a goal left out, when the budget is read, then the goal itself is untouched');

reset role;
select is(portal.money_goal_json(g, false)->'in_charts', 'false'::jsonb,
  'Given a goal left out, when the engine or Claude reads it, then it says so too')
from portal.money_goals g where g.id = (select v::bigint from fx where k = 'bike');

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select public.money_set_chart_goal(null, true);
select ok(not (public.money_budget('2026-11-01', '2026-11-16')->'goals'->0 ? 'in_charts'),
  'Given every goal put back, when the budget is read, then none is left out');

select * from finish();
rollback;
