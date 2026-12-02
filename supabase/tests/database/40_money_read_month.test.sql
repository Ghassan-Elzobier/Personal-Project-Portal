-- Suite: Money, the month money_read counts from
--
-- The page passes the month it is in, by the portal's clock, and money_read counts
-- the category totals and the unsorted payments from that month's first day, not
-- from the database's own date. money_read() with no month still reads the database's.

begin;
create extension if not exists pgtap with schema extensions;

select plan(7);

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
-- Two made-up payments no rule knows, in November and October 2026.
select public.money_ingest_transactions((select v::bigint from fx where k = 'run'), (select v::bigint from fx where k = 'account'),
  jsonb_build_array(
    pg_temp.row('m1', '2026-11-14', -650, 'EXAMPLE BAKERY', 'example-bakery'),
    pg_temp.row('m2', '2026-10-20', -900, 'EXAMPLE KIOSK', 'example-kiosk')),
  '[]'::jsonb);
select public.money_sync_end((select v::bigint from fx where k = 'run'), 'ok');

select is(public.money_read('2026-11-16')->>'month', '2026-11-01',
  'Given the page''s clock on 16 November, when it reads Money, then the month is November');
select is((public.money_read('2026-11-16')->>'unsorted')::integer, 1,
  'and only November''s payment counts as unsorted this month');
select is(public.money_read('2026-12-02')->>'month', '2026-12-01',
  'Given the clock on 2 December, then the month is December');
select is((public.money_read('2026-12-02')->>'unsorted')::integer, 0,
  'and nothing from November counts as unsorted this month');
select is(public.money_read()->>'month', date_trunc('month', current_date)::date::text,
  'Given no month, then money_read counts from the database''s month, as before');

reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$ select public.money_read('2026-11-16') $$, '42501', null, 'anon reads nothing');
reset role;
select ok(not has_function_privilege('anon', 'public.money_read(date)', 'execute'), 'and anon may not call it at all');

select * from finish();
rollback;
