-- Suite: Money, a sorted bill still covers the category its payments land in
--
-- Sorting a bill into Subscriptions replaces its category, but its payments keep theirs.
-- Each bill now comes back with `covers`: the bills category its latest payment landed
-- in, when that is a bills category other than its own. Made-up merchants and amounts.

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

create function pg_temp.covers(p_merchant text)
returns jsonb
language sql
as $$
  select b->'covers'
  from jsonb_array_elements(public.money_budget(date_trunc('month', current_date)::date,
                                                (current_date - (extract(isodow from current_date)::int - 1))::date)
                            ->'bills') b
  where (b->>'merchant_key') = p_merchant;
$$;

create temp table fx (k text primary key, v text) on commit drop;
grant select, insert, update on fx to authenticated;
insert into fx values ('owner', pg_temp.make_user('covers-owner@test.local')::text);
insert into portal.members (account_id, role, display_name) values
  ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select public.money_connect('[{"uid": "acc-1", "name": "Current account", "kind": "current", "last4": "1234"}]'::jsonb);
insert into fx values ('account', (public.money_read()->'accounts'->0->>'id'));
reset role;

-- Three made-up monthly bills of 30 pounds, each paid twice:
-- broadband sorted into Subscriptions, its payments still in Broadband and phone;
-- a streaming service whose payments are in Subscriptions, its own category;
-- a box sorted into Subscriptions whose payments are in Groceries, not a bills category.
insert into portal.money_bills (ident, merchant_key, band_pence, name, cadence, anchor_on, expected_pence, category_id)
select m || '~3000', m, 3000, upper(m), 'monthly', current_date - 30, 3000,
       (select id from portal.money_categories where key = 'subscriptions')
from unnest(array['example-broadband', 'example-stream', 'example-box']) m;

insert into portal.bank_transactions (account_id, status, source, fingerprint, booked_on, made_on, pence, method,
                                      description, merchant_key, category_id)
select (select v::bigint from fx where k = 'account'), 'booked', 'lunchflow', encode(sha256(('covers-' || m || d)::bytea), 'hex'),
       current_date - d, current_date - d, -3000, 'card', upper(m), m, (select id from portal.money_categories where key = c)
from (values ('example-broadband', 'broadband-phone'), ('example-stream', 'subscriptions'), ('example-box', 'groceries')) s (m, c)
cross join (values (1), (31)) days (d);

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select is(pg_temp.covers('example-broadband'), '["broadband-phone"]'::jsonb,
  'Given a bill sorted into Subscriptions, When the budget is read, Then it covers the bills category its payments land in');
select is((select b->>'category' from jsonb_array_elements(public.money_budget(date_trunc('month', current_date)::date,
           (current_date - (extract(isodow from current_date)::int - 1))::date)->'bills') b
           where b->>'merchant_key' = 'example-broadband'), 'subscriptions',
  'and it is still listed in Subscriptions');
select is(pg_temp.covers('example-stream'), '[]'::jsonb,
  'Given a bill whose payments land in its own category, Then it covers nothing more');
select is(pg_temp.covers('example-box'), '[]'::jsonb,
  'Given a bill whose payments land in a category that is not a bills one, Then it covers nothing more');
reset role;

-- A bill with no payment yet covers nothing more.
insert into portal.money_bills (ident, merchant_key, band_pence, name, cadence, anchor_on, expected_pence, category_id)
values ('example-new~3000', 'example-new', 3000, 'EXAMPLE NEW', 'monthly', current_date, 3000,
        (select id from portal.money_categories where key = 'subscriptions'));
select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select is(pg_temp.covers('example-new'), '[]'::jsonb,
  'Given a bill with no payment yet, Then it covers nothing more');
reset role;

select * from finish();
rollback;
