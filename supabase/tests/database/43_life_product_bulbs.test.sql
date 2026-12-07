-- Suite: a product's pack can be in bulbs (20261206173000_life_product_bulbs.sql)
--
-- Garlic is counted in cloves but sold in bulbs, so its product is saved as the
-- bulbs its link says. Units the app doesn't know are still refused.

begin;
create extension if not exists pgtap with schema extensions;

select plan(3);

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
grant select on fx to authenticated, anon;
insert into fx values ('owner', pg_temp.make_user('bulbs-owner@test.local')::text);
insert into portal.members (account_id, role, display_name) values
  ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));

select lives_ok($$
  select public.life_save_product('example-garlic', 'https://www.sainsburys.co.uk/gol-ui/product/example-garlic-x4', 'Example garlic', 4, 'bulb')
$$, 'Given a garlic link saying x4, when its pack is saved as 4 bulbs, then it is kept');
select is(
  (select p->>'pack_unit' from jsonb_array_elements(public.life_read('2027-03-01')->'products') p where p->>'item' = 'example-garlic'),
  'bulb',
  'and it reads back in bulbs'
);
select throws_ok($$
  select public.life_save_product('example-garlic', 'https://www.sainsburys.co.uk/gol-ui/product/example-garlic-x4', 'Example garlic', 4, 'crate')
$$, '23514', null, 'a unit the app does not know is still refused');

select * from finish();
rollback;
