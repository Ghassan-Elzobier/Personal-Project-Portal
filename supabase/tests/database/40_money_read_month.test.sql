-- Suite: Money's month comes from the app's clock
--
-- money_read(p_month_start) counts "this month" from the month the app asks for, not
-- the database's own date, so the page's "November so far" agrees with the rest of
-- the page (and the tests' fixed clock). money_read() still answers for today's month,
-- for a deployment that has not moved on yet. Anon gets nothing.

begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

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

create function pg_temp.row(p_fp text, p_day date, p_pence bigint, p_text text, p_merchant text)
returns jsonb
language sql
as $$
  select jsonb_build_object('fingerprint', encode(sha256(convert_to(p_fp, 'UTF8')), 'hex'), 'booked_on', p_day,
    'made_on', p_day, 'pence', p_pence, 'method', 'card', 'description', p_text, 'merchant_key', p_merchant);
$$;

create temp table fx (k text primary key, v text) on commit drop;
grant select, insert, update on fx to authenticated, anon;
insert into fx values ('owner', pg_temp.make_user('money-month-owner@test.local')::text);
insert into portal.members (account_id, role, display_name) values
  ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select public.money_connect('[{"uid": "acc-1", "name": "Current account", "kind": "current", "last4": "1234"}]'::jsonb);
insert into fx values ('account', (public.money_read()->'accounts'->0->>'id'));
insert into fx values ('run', (public.money_sync_begin('connect')->>'run'));
-- Two unsorted payments in a month long past, and none since.
select public.money_ingest_transactions((select v::bigint from fx where k = 'run'), (select v::bigint from fx where k = 'account'),
  jsonb_build_array(
    pg_temp.row('m1', date '2020-03-10', -500, 'EXAMPLE STALL ONE', 'example-stall-one'),
    pg_temp.row('m2', date '2020-03-20', -700, 'EXAMPLE STALL TWO', 'example-stall-two')),
  '[]'::jsonb);
select public.money_sync_end((select v::bigint from fx where k = 'run'), 'ok');

select is(public.money_read(date '2020-03-01')->>'month', '2020-03-01',
  'Given the app asks for March 2020, then the month is March 2020');
select is((public.money_read(date '2020-03-01')->>'unsorted')::integer, 2,
  'and that month''s unsorted payments are counted');
select is(public.money_read(date '2020-03-16')->>'month', '2020-03-01',
  'When the app passes a day mid-month, then the month starts on the first');
select is(public.money_read()->>'month', date_trunc('month', current_date)::date::text,
  'When the old read is called without a month, then it answers for today''s month');
select is((public.money_read()->>'unsorted')::integer, 0, 'and counts none of March 2020');

reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$ select public.money_read(date '2020-03-01') $$, '42501', null,
  'When anon reads Money for a month, then it is refused');

select * from finish();
rollback;
