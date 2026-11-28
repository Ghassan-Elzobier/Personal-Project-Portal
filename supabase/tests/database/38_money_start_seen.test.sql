-- Suite: Money, a regular cost starts itself when its payments show up (part 13)
--
-- An undated regular cost comes with the payments that look like it since the day it was
-- added, never to the bill it replaces, and that day as seen_from. The engine's
-- goal_starts sets the start, marked as seen, only on an undated cost without an adopted
-- bill. "Not started yet" (the owner sending no start and a look_from) clears it, and
-- only the owner can set look_from.

begin;
create extension if not exists pgtap with schema extensions;

select plan(9);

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

create function pg_temp.as_anon()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'anon', true);
end;
$$;

create function pg_temp.goal(p_name text)
returns jsonb
language sql
as $$
  select g from jsonb_array_elements(
    public.money_budget(date_trunc('month', current_date)::date, current_date)->'goals') g
  where g->>'name' = p_name;
$$;

create temp table fx (k text primary key, v text) on commit drop;
grant select, insert, update on fx to authenticated, anon;
insert into fx values ('owner', pg_temp.make_user('money13-owner@test.local')::text);
insert into portal.members (account_id, role, display_name) values
  ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');
insert into portal.mcp_tokens (account_id, client_id, access_hash, access_expires_at, refresh_hash, refresh_expires_at) values
  ((select v::uuid from fx where k = 'owner'), 'test', encode(sha256('money13-live'), 'hex'), now() + interval '1 hour',
   encode(sha256('money13-live-refresh'), 'hex'), now() + interval '1 day');

delete from portal.money_goals;
select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select public.money_connect('[{"uid": "acc-1", "name": "Current account", "kind": "current", "last4": "1234"}]'::jsonb);
select public.job_key_set(encode(sha256('money13-sync'), 'hex'), 'bank-sync', 'Scheduled sync');
insert into fx values ('account', (public.money_read()->'accounts'->0->>'id'));
insert into fx values
  ('swim', public.money_save_goal('{"name": "Example swim", "kind": "recurring", "cost_pence": 4000,
    "cadence": "monthly", "replaces_merchant_key": "example-pool-old"}'::jsonb)::text),
  ('gym', public.money_save_goal(jsonb_build_object('name', 'Example gym', 'kind', 'recurring', 'cost_pence', 12000,
    'cadence', 'monthly', 'start_on', current_date - 10))::text),
  ('club', public.money_save_goal('{"name": "Example club", "kind": "recurring", "cost_pence": 3000,
    "cadence": "monthly"}'::jsonb)::text);
reset role;

-- Near its cost: one before it was added, one today, one to the bill it replaces; and a big shop.
insert into portal.bank_transactions (account_id, status, source, fingerprint, booked_on, made_on, pence, method,
                                      description, merchant_key)
select (select v::bigint from fx where k = 'account'), 'booked', 'lunchflow', encode(sha256(x.k::bytea), 'hex'),
       x.d, x.d, x.p, 'card', upper(x.m), x.m
from (values ('money13-a', current_date - 1, -4000, 'example-pool'),
             ('money13-b', current_date, -4100, 'example-pool'),
             ('money13-c', current_date, -4000, 'example-pool-old'),
             ('money13-d', current_date, -9000, 'example-shop')) x (k, d, p, m);

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select is(pg_temp.goal('Example swim')->'payments', jsonb_build_array(jsonb_build_object('on', current_date,
  'pence', 4100, 'merchant', 'example-pool')),
  'Given an undated regular cost, then the payments near its cost since it was added come with it, never to the bill it replaces');
select is(pg_temp.goal('Example swim')->>'seen_from', current_date::text,
  'and it says the day those payments are read from');
select is(pg_temp.goal('Example gym') ? 'seen_from' or pg_temp.goal('Example gym') ? 'start_seen', false,
  'A dated regular cost reads as before');
reset role;

-- The engine adopted a bill for the club before any start.
insert into portal.money_bills (ident, merchant_key, name, cadence, anchor_on, expected_pence, status, added_by)
values ('example-club', 'example-club', 'Example club', 'monthly', current_date - 9, 3000, 'active', 'engine');
insert into fx values ('bill', (select id from portal.money_bills where ident = 'example-club')::text);
select pg_temp.as_anon();
select public.money_engine_apply(jsonb_build_object('goal_bills', jsonb_build_array(jsonb_build_object(
  'goal', (select v::bigint from fx where k = 'club'),
  'bill', (select v::bigint from fx where k = 'bill')))), 'money13-sync');
select public.money_engine_apply(jsonb_build_object('goal_starts', jsonb_build_array(
  jsonb_build_object('goal', (select v::bigint from fx where k = 'swim'), 'on', current_date),
  jsonb_build_object('goal', (select v::bigint from fx where k = 'gym'), 'on', current_date),
  jsonb_build_object('goal', (select v::bigint from fx where k = 'club'), 'on', current_date))), 'money13-sync');
reset role;
select is((select array_agg(array[name, coalesce(start_on::text, '-'), start_seen::text] order by name)
           from portal.money_goals),
  array[array['Example club', '-', 'false'], array['Example gym', (current_date - 10)::text, 'false'],
        array['Example swim', current_date::text, 'true']],
  'When the engine sees a start, then it is set and marked seen only on the undated cost without an adopted bill');

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select is(array[pg_temp.goal('Example swim')->>'start_seen', (pg_temp.goal('Example swim') ? 'seen_from')::text],
  array['true', 'false'], 'and the budget says the start was seen');

-- Not started yet: no start, and nothing before tomorrow counts again.
select public.money_save_goal(jsonb_build_object('id', (select v::bigint from fx where k = 'swim'),
  'start_on', null, 'look_from', current_date + 1));
reset role;
select is((select array[coalesce(start_on::text, '-'), start_seen::text, look_from::text] from portal.money_goals
           where id = (select v::bigint from fx where k = 'swim')),
  array['-', 'false', (current_date + 1)::text],
  'When the owner says it has not started, then the start is cleared and payments before look_from are left out');
select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select is(array[pg_temp.goal('Example swim')->'payments', pg_temp.goal('Example swim')->'seen_from'],
  array['[]'::jsonb, to_jsonb(current_date + 1)], 'so the payment already seen no longer comes with it');
select public.money_save_goal(jsonb_build_object('id', (select v::bigint from fx where k = 'gym'),
  'start_on', current_date - 3));
select public.money_set_claude_access('plan');
reset role;
select is((select start_seen from portal.money_goals where id = (select v::bigint from fx where k = 'gym')), false,
  'A start the owner sets is never marked seen');

select pg_temp.as_anon();
select public.money_claude_set_plan(jsonb_build_object('goals', jsonb_build_array(jsonb_build_object(
  'id', (select v::bigint from fx where k = 'swim'), 'look_from', current_date - 30))),
  encode(sha256('money13-live'), 'hex'));
reset role;
select is((select look_from from portal.money_goals where id = (select v::bigint from fx where k = 'swim')),
  current_date + 1, 'Claude cannot move look_from');

select * from finish();
rollback;
