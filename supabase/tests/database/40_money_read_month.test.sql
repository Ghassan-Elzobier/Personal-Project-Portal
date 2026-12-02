-- Suite: Money, this month is the page's month
--
-- money_read(p_month) counts each category's money out and the unsorted payments
-- from the first of the month the page passes, as the portal's clock sees it, never
-- from the database's own date. The page on 16 November counts November; the same
-- payments on 2 December count nothing for December. Only the owner reads it.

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

-- A category's money out in a read, by its key.
create function pg_temp.out_pence(p_read jsonb, p_key text)
returns bigint
language sql
as $$
  select (c->>'out_pence')::bigint from jsonb_array_elements(p_read->'categories') c where c->>'key' = p_key;
$$;

create temp table fx (k text primary key, v text) on commit drop;
grant select, insert, update on fx to authenticated, anon;
insert into fx values ('owner', pg_temp.make_user('money15-owner@test.local')::text);
insert into portal.members (account_id, role, display_name) values
  ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select public.money_connect('[{"uid": "acc-1", "name": "Current account", "kind": "current", "last4": "1234"}]'::jsonb);
insert into fx values ('account', (public.money_read('2026-11-16')->'accounts'->0->>'id'));
insert into fx values ('run', (public.money_sync_begin('connect')->>'run'));
select public.money_ingest_transactions((select v::bigint from fx where k = 'run'), (select v::bigint from fx where k = 'account'),
  jsonb_build_array(
    pg_temp.row('oct', '2026-10-20', -2500, 'SAINSBURYS S/MKTS LONDON', 'sainsburys-smkts'),
    pg_temp.row('nov', '2026-11-10', -1234, 'SAINSBURYS S/MKTS LONDON NOV', 'sainsburys-smkts'),
    pg_temp.row('cafe', '2026-11-12', -350, 'EXAMPLE CAFE', 'example-cafe')),
  '[]'::jsonb);
select public.money_sync_end((select v::bigint from fx where k = 'run'), 'ok');

select is(public.money_read('2026-11-16')->>'month', '2026-11-01',
  'Given the page''s day is 16 November, then this month starts on 1 November');
select is(pg_temp.out_pence(public.money_read('2026-11-16'), 'groceries'), 1234::bigint,
  'and only November''s groceries count as this month''s money out');
select is((public.money_read('2026-11-16')->>'unsorted')::integer, 1,
  'and November''s unsorted payment counts');
select is(public.money_read('2026-12-02')->>'month', '2026-12-01',
  'When the page''s day is 2 December, then this month starts on 1 December');
select is(pg_temp.out_pence(public.money_read('2026-12-02'), 'groceries'), 0::bigint,
  'and November''s payments no longer count, whatever the database''s own date');
select is((public.money_read('2026-12-02')->>'unsorted')::integer, 0,
  'and nothing is unsorted this month');

-- Who gets in
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$ select public.money_read('2026-11-16') $$, '42501', null, 'anon reads nothing');

select * from finish();
rollback;
