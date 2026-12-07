-- Life: an ingredient can have more than one Sainsbury's product saved.
--
-- portal.kitchen_products kept one product per ingredient, so the week's list could
-- only buy one pack size whatever the week needed. Sainsbury's sells many foods in
-- more than one size (pork shoulder in 600 g and 900 g, sausages in sixes and
-- eights), and the right one changes with the week's portions: 800 g leaves 100 g
-- from a 900 g pack but 400 g from two 600 g ones. Now each saved product is a row
-- of its own, one per ingredient and link, each with its own label checks, and the
-- list picks the size, or mix of sizes, that costs least once waste is counted.
--
-- life_save_product keeps its signature for the deployment still serving: it saves
-- or updates the product at that link (a new link adds a size rather than replacing
-- the old one), and a null link still forgets every product of the ingredient.
-- life_save_product_size is what the app calls now: it saves one product, replacing
-- the one at p_was_url when the link was edited, and forgets just that one when
-- p_url is null. life_read already returns every row.

alter table portal.kitchen_products drop constraint kitchen_products_pkey;
alter table portal.kitchen_products add primary key (item, url);

create or replace function public.life_save_product(
  p_item text,
  p_url text,
  p_name text default null,
  p_pack_qty numeric default null,
  p_pack_unit text default null,
  p_pence integer default null,
  p_checked text[] default '{}',
  p_access_hash text default null
)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  perform portal.require_life_owner(p_access_hash);
  if p_url is null then
    delete from portal.kitchen_products where item = p_item;
    return;
  end if;
  insert into portal.kitchen_products (item, url, name, pack_qty, pack_unit, pence, checked)
  values (p_item, p_url, trim(p_name), p_pack_qty, p_pack_unit, p_pence, coalesce(p_checked, '{}'))
  on conflict (item, url) do update
    set name = excluded.name, pack_qty = excluded.pack_qty, pack_unit = excluded.pack_unit,
        pence = excluded.pence, checked = excluded.checked, updated_at = now();
end;
$function$;

-- One product of an ingredient. p_was_url names the product being edited: it goes
-- when the link changed. A null p_url forgets the product at p_was_url alone.
create function public.life_save_product_size(
  p_item text,
  p_was_url text,
  p_url text,
  p_name text default null,
  p_pack_qty numeric default null,
  p_pack_unit text default null,
  p_pence integer default null,
  p_checked text[] default '{}',
  p_access_hash text default null
)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  perform portal.require_life_owner(p_access_hash);
  if p_was_url is not null and p_was_url is distinct from p_url then
    delete from portal.kitchen_products where item = p_item and url = p_was_url;
  end if;
  if p_url is null then
    return;
  end if;
  insert into portal.kitchen_products (item, url, name, pack_qty, pack_unit, pence, checked)
  values (p_item, p_url, trim(p_name), p_pack_qty, p_pack_unit, p_pence, coalesce(p_checked, '{}'))
  on conflict (item, url) do update
    set name = excluded.name, pack_qty = excluded.pack_qty, pack_unit = excluded.pack_unit,
        pence = excluded.pence, checked = excluded.checked, updated_at = now();
end;
$function$;

revoke all on function public.life_save_product_size(text, text, text, text, numeric, text, integer, text[], text) from public;
grant execute on function public.life_save_product_size(text, text, text, text, numeric, text, integer, text[], text) to anon, authenticated, service_role;
