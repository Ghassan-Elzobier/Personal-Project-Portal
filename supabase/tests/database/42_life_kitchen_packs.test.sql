-- Suite: every pack keeps its own date (20261206123000_life_kitchen_packs.sql)
--
-- A shop's new pack sits beside what is left of the old one, each with its own
-- good-until date, instead of adding to it and taking its date. A change that names
-- a pack acts on that pack alone; one that names none works on the item as before,
-- so the deployment still serving keeps working. life_read gives each item's total
-- and soonest date in 'stock' and every pack in 'packs'.

begin;
create extension if not exists pgtap with schema extensions;

select plan(20);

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
grant select, insert, update on fx to authenticated, anon;
insert into fx values ('owner', pg_temp.make_user('packs-owner@test.local')::text);
insert into portal.members (account_id, role, display_name) values
  ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');

-- Reads go through life_read, as the app's do.
create function pg_temp.packs(p_item text)
returns text
language sql
as $$
  select coalesce(string_agg((p->>'qty')::numeric::text || '@' || coalesce(p->>'good_until', 'none'), ' ' order by p->>'good_until' nulls last), '')
    from jsonb_array_elements(public.life_read('2027-03-01')->'packs') p where p->>'item' = p_item;
$$;

create function pg_temp.stock(p_item text)
returns jsonb
language sql
as $$
  select s from jsonb_array_elements(public.life_read('2027-03-01')->'stock') s where s->>'item' = p_item;
$$;

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select public.life_save_plan('2027-03-01', '{"shop": {}}');
select public.life_stock('[{"item": "example-bread", "qty": 200, "good_until": "2027-03-02"}]', 'set');

-- A shop
select lives_ok($$
  select public.life_land_shop('2027-03-01',
    '[{"mode": "add", "changes": [{"item": "example-bread", "qty": 500, "good_until": "2027-03-05"}, {"item": "example-oil", "qty": 500, "status": "have", "good_until": null}]}]',
    '{"shop": {"deliveredOn": "2027-03-01"}}')
$$, 'Given 200 g good until Tuesday, when a 500 g pack good until Friday lands');
select is(pg_temp.packs('example-bread'), '200.00@2027-03-02 500.00@2027-03-05', 'then each pack keeps its own amount and date');
select is((pg_temp.stock('example-bread')->>'qty')::numeric, 700.00, 'and the item reads as their total');
select is(pg_temp.stock('example-bread')->>'good_until', '2027-03-02', 'with the soonest date');
select is(pg_temp.stock('example-oil')->>'status', 'have', 'a staple is marked in');
select is(pg_temp.packs('example-oil'), '500.00@none', 'and its amount is counted in, with no date');

-- Cooking takes from the pack it names, and Undo puts it back there
insert into fx values ('batch', (select public.life_cook('bolognese', '2027-03-01', 2, 1, 0,
  '[{"item": "example-bread", "qty": 200, "good_until": "2027-03-02"}, {"item": "example-bread", "qty": 50, "good_until": "2027-03-05"}]'::jsonb)));
select is(pg_temp.packs('example-bread'), '450.00@2027-03-05', 'When a cook takes the first pack and some of the next, then the first is gone');
select lives_ok($$ select public.life_uncook((select v::bigint from fx where k = 'batch')) $$, 'When the cook is undone');
select is(pg_temp.packs('example-bread'), '200.00@2027-03-02 500.00@2027-03-05', 'then every pack is back as it was');

-- Undoing the shop
select lives_ok($$
  select public.life_land_shop('2027-03-01',
    '[{"mode": "add", "changes": [{"item": "example-bread", "qty": -500, "good_until": "2027-03-05"}, {"item": "example-oil", "qty": -500, "status": null, "good_until": null}]}]',
    '{"shop": {}}')
$$, 'When the shop is undone');
select is(pg_temp.packs('example-bread'), '200.00@2027-03-02', 'then the old pack is exactly as it was');
select is(pg_temp.packs('example-oil'), '', 'and the staple''s count is gone');
select is(pg_temp.stock('example-oil')->>'status', null, 'with its status back');

-- Changes that name no pack work on the item as before
select public.life_stock('[{"item": "example-bread", "qty": 300, "good_until": "2027-03-06"}]', 'add');
select public.life_stock('[{"item": "example-bread", "qty": -250}]', 'add');
select is(pg_temp.packs('example-bread'), '250.00@2027-03-06', 'an amount taken with no pack named comes off the pack that goes off first, then the next');
select public.life_stock('[{"item": "example-bread", "qty": 40}]', 'add');
select is(pg_temp.packs('example-bread'), '290.00@2027-03-06', 'one put back goes on the pack that keeps longest');
select public.life_stock('[{"item": "example-bread", "qty": 100, "good_until": "2027-03-09"}]', 'add');
select public.life_stock('[{"item": "example-bread", "qty": 120}]', 'set');
select is(pg_temp.packs('example-bread'), '120.00@2027-03-06', 'set leaves the item one pack with its soonest date');
select public.life_stock('[{"item": "example-bread", "good_until": "2027-03-04"}]', 'add');
select is(pg_temp.packs('example-bread'), '120.00@2027-03-04', 'a date alone gives the item''s food that date');
select public.life_stock('[{"item": "example-bread", "qty": 0, "good_until": null}]', 'set');
select is(pg_temp.packs('example-bread'), '', 'and nothing left means no pack');

-- Closed to the API roles
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$ select * from portal.kitchen_packs $$, '42501', null, 'anon cannot read the packs table');
reset role;
set local role authenticated;
select throws_ok($$ select * from portal.kitchen_packs $$, '42501', null, 'nor can a signed-in user');

select * from finish();
rollback;
