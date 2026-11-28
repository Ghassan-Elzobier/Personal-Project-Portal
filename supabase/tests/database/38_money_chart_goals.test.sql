-- Suite: Money, part 14: goals left out of the charts
--
-- The owner unticks a goal to see the charts without it, and ticks it back, or puts
-- every goal back at once. Nobody else can read or change the ticks, and leaving a
-- goal out of the charts leaves the goal itself (its status) alone.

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

create temp table fx (k text primary key, v text) on commit drop;
grant select, insert on fx to authenticated;
insert into fx values ('owner', pg_temp.make_user('money-charts-owner@test.local')::text);
insert into fx values ('stranger', pg_temp.make_user('money-charts-stranger@test.local')::text);
insert into portal.members (account_id, role, display_name) values ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');

delete from portal.money_goals;
select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
insert into fx values ('bike', public.money_save_goal('{"name": "Example bike", "kind": "saving", "target_pence": 50000}'::jsonb)::text);
insert into fx values ('trip', public.money_save_goal('{"name": "Example trip", "kind": "saving", "target_pence": 90000}'::jsonb)::text);

select is(public.money_charts_without(), '{}'::bigint[],
  'Given new goals, when the ticks are read, then every goal is in the charts');

select public.money_set_chart_goal((select v::bigint from fx where k = 'bike'), false);
select is(public.money_charts_without(), array[(select v::bigint from fx where k = 'bike')],
  'Given the owner unticks a goal, when the ticks are read, then that goal is left out');
select is(public.money_budget('2026-11-01', '2026-11-16')->'goals'->0->>'status', 'active',
  'Given a goal left out of the charts, when the budget is read, then the goal is still active: the plan counts it');

select public.money_set_chart_goal((select v::bigint from fx where k = 'trip'), false);
select public.money_set_chart_goal((select v::bigint from fx where k = 'bike'), true);
select is(public.money_charts_without(), array[(select v::bigint from fx where k = 'trip')],
  'Given the owner ticks a goal back, when the ticks are read, then only the other is left out');

select public.money_set_chart_goal(null, true);
select is(public.money_charts_without(), '{}'::bigint[],
  'Given the owner puts every goal back, when the ticks are read, then none is left out');

select throws_ok($$ select public.money_set_chart_goal(-1, false) $$, 'P0002', null,
  'Given a goal that does not exist, when it is unticked, then the database says so');

select pg_temp.act_as((select v::uuid from fx where k = 'stranger'));
select throws_ok($$ select public.money_charts_without() $$, '42501', null,
  'Given someone who is not the owner, when they read the ticks, then they are refused');
select throws_ok($$ select public.money_set_chart_goal(null, true) $$, '42501', null,
  'Given someone who is not the owner, when they change the ticks, then they are refused');

select * from finish();
rollback;
