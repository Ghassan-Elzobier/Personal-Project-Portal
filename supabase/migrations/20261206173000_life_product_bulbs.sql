-- A product's pack can be counted in bulbs, for garlic: a link's "x4" is four bulbs,
-- which the app counts in cloves (src/lib/life/pack.ts). Only widens what is allowed,
-- so the deployment still serving keeps working.
alter table portal.kitchen_products drop constraint kitchen_products_pack_unit_check;
alter table portal.kitchen_products
  add constraint kitchen_products_pack_unit_check check (pack_unit in ('g', 'ml', 'each', 'bulb'));
