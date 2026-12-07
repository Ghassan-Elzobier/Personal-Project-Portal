-- Suite: an ingredient can have more than one product (20261206180000_life_product_sizes.sql)
--
-- Each Sainsbury's size is its own saved product, with its own label checks, so the
-- list can choose between them. Editing one replaces only that one, forgetting one
-- keeps the others, and the old save still works for the deployment still serving.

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

create temp table fx (k text primary key, v text) on commit drop;
grant select on fx to authenticated, anon;
insert into fx values ('owner', pg_temp.make_user('sizes-owner@test.local')::text);
insert into fx values ('stranger', pg_temp.make_user('sizes-stranger@test.local')::text);
insert into portal.members (account_id, role, display_name) values
  ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');

-- What life_read gives for an item: each product as "pack_qty:checked", by pack size.
create function pg_temp.sizes(p_item text)
returns text
language sql
as $$
  select coalesce(string_agg((p->>'pack_qty')::numeric::text || ':' || (p->'checked')::text, ' ' order by (p->>'pack_qty')::numeric), '')
    from jsonb_array_elements(public.life_read('2027-03-01')->'products') p where p->>'item' = p_item;
$$;

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));

select lives_ok($$
  select public.life_save_product_size('example-pork', null, 'https://www.sainsburys.co.uk/gol-ui/product/example-pork-600g', 'Example pork 600g', 600, 'g', 300, '{gluten}');
  select public.life_save_product_size('example-pork', null, 'https://www.sainsburys.co.uk/gol-ui/product/example-pork-900g', 'Example pork 900g', 900, 'g', 420, '{}');
$$, 'Given two sizes of one ingredient, when both are saved');
select is(pg_temp.sizes('example-pork'), '600.00:["gluten"] 900.00:[]', 'then both are kept, each with its own label checks');

select lives_ok($$
  select public.life_save_product_size('example-pork', 'https://www.sainsburys.co.uk/gol-ui/product/example-pork-900g',
    'https://www.sainsburys.co.uk/gol-ui/product/example-pork-1kg', 'Example pork 1kg', 1000, 'g', 450, '{gluten}')
$$, 'When the big one''s link is edited to another product');
select is(pg_temp.sizes('example-pork'), '600.00:["gluten"] 1000.00:["gluten"]', 'then it replaces that one alone');

select lives_ok($$
  select public.life_save_product_size('example-pork', 'https://www.sainsburys.co.uk/gol-ui/product/example-pork-600g', null)
$$, 'When the small one is forgotten');
select is(pg_temp.sizes('example-pork'), '1000.00:["gluten"]', 'then the other size stays');

select public.life_save_product('example-pork', 'https://www.sainsburys.co.uk/gol-ui/product/example-pork-600g', 'Example pork 600g', 600, 'g', 300, '{}');
select is(pg_temp.sizes('example-pork'), '600.00:[] 1000.00:["gluten"]', 'Given the old save, a new link adds a size');
select public.life_save_product('example-pork', null);
select is(pg_temp.sizes('example-pork'), '', 'and a null link still forgets every size');

select pg_temp.act_as((select v::uuid from fx where k = 'stranger'));
select throws_ok($$
  select public.life_save_product_size('example-pork', null, 'https://www.sainsburys.co.uk/gol-ui/product/example-pork-600g', 'X', 600, 'g')
$$, '42501', null, 'Someone else saves no product');

select * from finish();
rollback;
