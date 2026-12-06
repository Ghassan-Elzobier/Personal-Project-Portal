-- Life: every pack in the kitchen keeps its own good-until date.
--
-- portal.kitchen_stock kept one row per item, so a shop added its amount to what
-- was left and overwrote the date: 200 g good until Tuesday plus a fresh 500 g pack
-- read as 700 g good until Friday, and the 200 g stayed on the books after it had
-- gone off. Now each pack is a row of portal.kitchen_packs (one per item and date;
-- two packs with the same date are one), and kitchen_stock keeps what is about the
-- item as a whole: a staple's have, low or out.
--
-- A change that names a good_until acts on that pack alone. A change without one
-- works on the item as it did, so the deployment still serving keeps working:
-- 'add' puts an amount on the pack that keeps longest (a new undated pack if there
-- is none) and takes one from the pack that goes off first; 'set' leaves the item
-- one pack of that amount; a date alone gives the item's food that date.
--
-- life_read keeps 'stock' (each item's total and soonest date, as one row per item
-- read before) and adds 'packs'. Existing rows move across with their amounts and
-- dates; the item's amount and date columns go, as every function that used them
-- is replaced here.

create table portal.kitchen_packs (
  id         bigint generated always as identity primary key,
  item       text not null check (item ~ '^[a-z0-9-]{1,60}$'),
  qty        numeric(10, 2) not null check (qty > 0 and qty < 1000000),
  good_until date,
  updated_at timestamptz not null default now(),
  constraint kitchen_packs_item_date_key unique nulls not distinct (item, good_until)
);
alter table portal.kitchen_packs enable row level security;
revoke all on table portal.kitchen_packs from public, anon, authenticated;

insert into portal.kitchen_packs (item, qty, good_until)
select item, qty, good_until from portal.kitchen_stock where qty > 0;

-- One pack's amount goes up by p_qty (down, when negative), never below nothing. A
-- pack with nothing left goes; one not there yet is made.
create function portal.life_pack_move(p_item text, p_until date, p_qty numeric)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_id bigint;
  v_qty numeric;
begin
  if p_qty is null or p_qty = 0 then
    return;
  end if;
  select id, qty into v_id, v_qty
    from portal.kitchen_packs
   where item = p_item and good_until is not distinct from p_until
     for update;
  if v_id is null then
    if p_qty > 0 then
      insert into portal.kitchen_packs (item, qty, good_until) values (p_item, p_qty, p_until);
    end if;
  elsif v_qty + p_qty > 0 then
    update portal.kitchen_packs set qty = v_qty + p_qty, updated_at = now() where id = v_id;
  else
    delete from portal.kitchen_packs where id = v_id;
  end if;
end;
$function$;
revoke all on function portal.life_pack_move(text, date, numeric) from public, anon, authenticated;

-- An amount of an item with no pack named: one put back goes on the pack that keeps
-- longest (a new undated one if none), one taken comes off the pack that goes off
-- first, then the next.
create function portal.life_item_move(p_item text, p_qty numeric)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_left numeric := -p_qty;
  v_pack record;
begin
  if p_qty is null or p_qty = 0 then
    return;
  end if;
  if p_qty > 0 then
    perform portal.life_pack_move(
      p_item,
      (select good_until from portal.kitchen_packs where item = p_item order by good_until desc nulls first limit 1),
      p_qty
    );
    return;
  end if;
  for v_pack in
    select id, qty from portal.kitchen_packs where item = p_item order by good_until asc nulls last, id for update
  loop
    exit when v_left <= 0;
    if v_pack.qty > v_left then
      update portal.kitchen_packs set qty = v_pack.qty - v_left, updated_at = now() where id = v_pack.id;
      v_left := 0;
    else
      delete from portal.kitchen_packs where id = v_pack.id;
      v_left := v_left - v_pack.qty;
    end if;
  end loop;
end;
$function$;
revoke all on function portal.life_item_move(text, numeric) from public, anon, authenticated;

-- Stock changes: [{item, qty?, status?, good_until?}]. With good_until, 'add' adds
-- qty to that pack (takes it, when negative) and 'set' leaves the item that one
-- pack. Without it, see the top of this file. A status replaces the item's.
create or replace function portal.life_stock_apply(p_changes jsonb, p_mode text)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v jsonb;
  v_item text;
  v_qty numeric;
  v_until date;
  v_total numeric;
begin
  if p_mode is null or p_mode not in ('add', 'set') then
    raise exception 'Mode is add or set.' using errcode = '22023';
  end if;
  for v in select * from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) loop
    v_item := v->>'item';
    v_qty := nullif(v->>'qty', '')::numeric;
    v_until := nullif(v->>'good_until', '')::date;
    if v ? 'status' then
      insert into portal.kitchen_stock (item, status) values (v_item, v->>'status')
      on conflict (item) do update set status = excluded.status, updated_at = now();
    end if;
    if v_qty is not null then
      if p_mode = 'set' then
        if not v ? 'good_until' then
          select min(good_until) into v_until from portal.kitchen_packs where item = v_item;
        end if;
        delete from portal.kitchen_packs where item = v_item;
        perform portal.life_pack_move(v_item, v_until, greatest(0, v_qty));
      elsif v ? 'good_until' then
        perform portal.life_pack_move(v_item, v_until, v_qty);
      else
        perform portal.life_item_move(v_item, v_qty);
      end if;
    elsif v ? 'good_until' then
      select sum(qty) into v_total from portal.kitchen_packs where item = v_item;
      delete from portal.kitchen_packs where item = v_item;
      perform portal.life_pack_move(v_item, v_until, coalesce(v_total, 0));
    end if;
  end loop;
end;
$function$;

-- What a cook used ([{item, qty, good_until?}]) out of stock (p_sign -1) or back in
-- (1, its Undo): from and to the pack each amount names, else as life_item_move.
create or replace function portal.life_stock_move(p_items jsonb, p_sign integer)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v jsonb;
begin
  for v in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if v ? 'good_until' then
      perform portal.life_pack_move(v->>'item', nullif(v->>'good_until', '')::date, p_sign * (v->>'qty')::numeric);
    else
      perform portal.life_item_move(v->>'item', p_sign * (v->>'qty')::numeric);
    end if;
  end loop;
end;
$function$;

-- As before, with 'stock' made from the packs (each item once: its total, its
-- staple status and its soonest date) and every pack in 'packs', soonest first.
create or replace function public.life_read(p_since date, p_access_hash text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  perform portal.require_life_owner(p_access_hash);
  return jsonb_build_object(
    'profile', (select data from portal.life_profile where id),
    'weights', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'kg', kg) order by day) from portal.body_weights where day >= p_since - 60), '[]'),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('start', start, 'data', data) order by start) from portal.meal_plans where start >= p_since - 14), '[]'),
    'meals', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'slot', slot, 'status', status, 'recipe', recipe, 'batch_gid', batch_gid::text, 'kcal', kcal, 'protein', protein, 'note', note) order by day, slot) from portal.meal_log where day >= p_since - 28), '[]'),
    'batches', coalesce((select jsonb_agg(jsonb_build_object('gid', gid::text, 'recipe', recipe, 'cooked_on', cooked_on, 'portions', portions, 'remaining', remaining, 'scale', scale, 'location', location, 'plan_start', plan_start, 'cook_id', cook_id, 'fine_until', fine_until) order by cooked_on, gid) from portal.meal_batches where remaining > 0 or cooked_on >= p_since - 14), '[]'),
    'ratings', coalesce((select jsonb_agg(jsonb_build_object('recipe', recipe, 'stars', stars, 'note', note)) from portal.recipe_ratings), '[]'),
    'last_had', coalesce((select jsonb_object_agg(recipe, last) from (select recipe, max(day) as last from portal.meal_log where recipe is not null and status = 'eaten' group by recipe) x), '{}'),
    'stock', coalesce((
      select jsonb_agg(jsonb_build_object('item', coalesce(s.item, p.item), 'qty', coalesce(p.qty, 0), 'status', s.status, 'good_until', p.good_until))
        from portal.kitchen_stock s
        full join (select item, sum(qty) as qty, min(good_until) as good_until from portal.kitchen_packs group by item) p using (item)
    ), '[]'),
    'packs', coalesce((select jsonb_agg(jsonb_build_object('item', item, 'qty', qty, 'good_until', good_until) order by item, good_until nulls last) from portal.kitchen_packs), '[]'),
    'products', coalesce((select jsonb_agg(jsonb_build_object('item', item, 'url', url, 'name', name, 'pack_qty', pack_qty, 'pack_unit', pack_unit, 'pence', pence, 'checked', to_jsonb(checked))) from portal.kitchen_products), '[]'),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'workout', workout, 'finished', finished_at is not null, 'feel', feel, 'notes', notes) order by day) from portal.gym_sessions where day >= p_since - 180), '[]'),
    'sets', coalesce((select jsonb_agg(jsonb_build_object('day', s.day, 'workout', g.workout, 'exercise', s.exercise, 'position', s.position, 'kg', s.kg, 'reps', s.reps, 'rir', s.rir) order by s.day, s.exercise, s.position) from portal.gym_sets s join portal.gym_sessions g using (day) where s.day >= p_since - 180), '[]')
  );
end;
$function$;

-- Nothing reads them any more: the packs hold every amount and date.
alter table portal.kitchen_stock drop column qty, drop column good_until;
