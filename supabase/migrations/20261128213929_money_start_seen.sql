-- Money, part 13: a regular cost with no start day starts itself when its payments show
-- up (issue #254).
--
--   money_goals.start_seen  true when the engine set start_on from the payments, so the
--                           Goals card says so and offers "Not started yet".
--   money_goals.look_from   payments before this day never count as a start: the owner
--                           sets it with "Not started yet". Empty: from the day the cost
--                           was added.
--
-- An undated cost now comes with the payments that look like it since then (never to
-- the bill it replaces), and its `seen_from` day; the app (src/lib/money/ongoing.ts,
-- seenStart) decides whether they show a start, and the engine stores it through
-- money_engine_apply's new goal_starts. Once stored, the cost works as a dated one.
--
-- Expand only: two columns with defaults; the functions keep their signatures. The JSON
-- gains start_seen only when true and seen_from only for an undated, unadopted cost, so
-- a dated cost reads as before.

alter table portal.money_goals
  add column start_seen boolean not null default false,
  add column look_from date;

-- As part 11 left it, and an undated cost (without an adopted bill) comes with the
-- payments that look like it since coalesce(look_from, the day it was added), never to
-- the merchant of the bill it replaces, and that day as seen_from.
create or replace function portal.money_goal_json(g portal.money_goals, p_named boolean)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'id', g.id, 'name', g.name, 'kind', g.kind, 'target_pence', g.target_pence, 'due_on', g.due_on,
    'repeats_yearly', g.repeats_yearly, 'held', g.held, 'saved_pence', g.saved_pence, 'saved_on', g.saved_on,
    'apr_bp', g.apr_bp, 'payment_pence', g.payment_pence,
    'merchant_key', case when p_named then g.merchant_key end,
    'category', (select key from portal.money_categories where id = g.category_id),
    'position', g.position, 'status', g.status, 'added_by', g.added_by,
    'moved_pence', coalesce((select -sum(t.pence) from portal.bank_transactions t
                             where g.merchant_key is not null and t.merchant_key = g.merchant_key
                               and t.made_on >= g.saved_on), 0),
    'spent_pence', coalesce((select -sum(t.pence) from portal.bank_transactions t
                             where g.category_id is not null and t.category_id = g.category_id and t.pence < 0
                               and t.made_on >= g.saved_on), 0))
  || case when g.kind <> 'recurring' then '{}'::jsonb else jsonb_build_object(
    'cost_pence', g.cost_pence, 'cadence', g.cadence, 'setup_pence', g.setup_pence,
    'replaces_merchant_key', case when p_named then g.replaces_merchant_key end,
    'replace_overlap', g.replace_overlap, 'start_on', g.start_on, 'weekday', g.weekday,
    'estimated', g.estimated, 'bill_id', g.bill_id,
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('on', m.made_on, 'pence', m.pence, 'merchant', m.merchant) order by m.made_on)
      from (
        select t.made_on, -t.pence as pence,
               case when p_named then t.merchant_key
                    else (dense_rank() over (order by t.merchant_key))::text end as merchant
        from portal.bank_transactions t
        where g.bill_id is null and t.pence < 0
          and case when g.start_on is not null then t.made_on >= g.start_on - 7
                   else t.made_on >= coalesce(g.look_from, g.created_at::date)
                        and t.merchant_key is distinct from g.replaces_merchant_key end
          and case when g.merchant_key is not null then t.merchant_key = g.merchant_key
                   else abs(-t.pence - g.cost_pence) <= g.cost_pence * 0.15 end
        order by t.made_on desc
        limit 40) m), '[]'))
    || case when g.start_seen then jsonb_build_object('start_seen', true) else '{}'::jsonb end
    || case when g.start_on is null and g.bill_id is null
            then jsonb_build_object('seen_from', coalesce(g.look_from, g.created_at::date)) else '{}'::jsonb end
  end;
$function$;
revoke all on function portal.money_goal_json(portal.money_goals, boolean) from public, anon, authenticated;

-- As part 11 left it; sending start_on (a day, or empty) clears start_seen, and only the
-- owner sets look_from.
create or replace function portal.money_put_goal(p jsonb, p_by text)
returns bigint
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_id bigint;
  v_cat bigint;
begin
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'Send the goal as an object.' using errcode = '22023';
  end if;
  if p->>'category' is not null then
    select id into v_cat from portal.money_categories where key = p->>'category';
    if v_cat is null then
      raise exception 'There is no category "%".', p->>'category';
    end if;
  end if;
  if p ? 'id' then
    update portal.money_goals
    set name = coalesce(p->>'name', name),
        kind = coalesce(p->>'kind', kind),
        target_pence = case when p ? 'target_pence' then (p->>'target_pence')::bigint else target_pence end,
        due_on = case when p ? 'due_on' then (p->>'due_on')::date else due_on end,
        repeats_yearly = coalesce((p->>'repeats_yearly')::boolean, repeats_yearly),
        held = coalesce(p->>'held', held),
        saved_pence = case when p_by = 'owner' and p ? 'saved_pence' then (p->>'saved_pence')::bigint else saved_pence end,
        saved_on = case when p_by = 'owner' and p ? 'saved_pence' then coalesce((p->>'saved_on')::date, current_date)
                        else saved_on end,
        apr_bp = case when p ? 'apr_bp' then (p->>'apr_bp')::integer else apr_bp end,
        payment_pence = case when p ? 'payment_pence' then (p->>'payment_pence')::bigint else payment_pence end,
        merchant_key = case when p ? 'merchant_key' then nullif(p->>'merchant_key', '') else merchant_key end,
        category_id = case when p ? 'category' then v_cat else category_id end,
        status = coalesce(p->>'status', status),
        cost_pence = case when p ? 'cost_pence' then (p->>'cost_pence')::bigint else cost_pence end,
        cadence = case when p ? 'cadence' then p->>'cadence' else cadence end,
        setup_pence = case when p ? 'setup_pence' then (p->>'setup_pence')::bigint else setup_pence end,
        replaces_merchant_key = case when p ? 'replaces_merchant_key' then nullif(p->>'replaces_merchant_key', '')
                                     else replaces_merchant_key end,
        replace_overlap = coalesce((p->>'replace_overlap')::boolean, replace_overlap),
        start_on = case when p ? 'start_on' then (p->>'start_on')::date else start_on end,
        start_seen = case when p ? 'start_on' then false else start_seen end,
        look_from = case when p_by = 'owner' and p ? 'look_from' then (p->>'look_from')::date else look_from end,
        weekday = case when p ? 'weekday' then (p->>'weekday')::smallint else weekday end,
        estimated = coalesce((p->>'estimated')::boolean, estimated),
        updated_at = now()
    where id = (p->>'id')::bigint
    returning id into v_id;
    if v_id is null then
      raise exception 'There is no goal %.', p->>'id';
    end if;
    return v_id;
  end if;
  insert into portal.money_goals (name, kind, target_pence, due_on, repeats_yearly, held, saved_pence, saved_on,
                                  apr_bp, payment_pence, merchant_key, category_id, position, added_by,
                                  cost_pence, cadence, setup_pence, replaces_merchant_key, replace_overlap,
                                  start_on, weekday, estimated)
  values (p->>'name', p->>'kind', (p->>'target_pence')::bigint, (p->>'due_on')::date,
          coalesce((p->>'repeats_yearly')::boolean, false), coalesce(p->>'held', 'account'),
          coalesce((p->>'saved_pence')::bigint, 0),
          -- Only the owner dates a saved figure in the past: a date from Claude would reach
          -- back over payments it may not read.
          coalesce(case when p_by = 'owner' then (p->>'saved_on')::date end, current_date),
          (p->>'apr_bp')::integer, (p->>'payment_pence')::bigint, nullif(p->>'merchant_key', ''), v_cat,
          coalesce((select max(position) from portal.money_goals), 0) + 1, p_by,
          (p->>'cost_pence')::bigint, p->>'cadence', (p->>'setup_pence')::bigint,
          nullif(p->>'replaces_merchant_key', ''), coalesce((p->>'replace_overlap')::boolean, false),
          (p->>'start_on')::date, (p->>'weekday')::smallint, coalesce((p->>'estimated')::boolean, false))
  returning id into v_id;
  return v_id;
end;
$function$;
revoke all on function portal.money_put_goal(jsonb, text) from public, anon, authenticated;

-- As part 11 left it, plus goal_starts: [{goal, on}], the start the engine saw in the
-- payments of an undated regular cost. Set only on an active regular cost with no start
-- and no adopted bill, and marked as seen.
create or replace function public.money_engine_apply(p jsonb, p_sync_key text default null)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  perform portal.require_job(p_sync_key, 'bank-sync');
  if jsonb_typeof(p) is distinct from 'object' or jsonb_array_length(coalesce(p->'set_aside', '[]')) > 30
     or jsonb_array_length(coalesce(p->'goal_bills', '[]')) > 30
     or jsonb_array_length(coalesce(p->'goal_starts', '[]')) > 30 then
    raise exception 'Send what the engine decided as an object.' using errcode = '22023';
  end if;
  update portal.money_settings
  set week_amount_pence = case when p ? 'week_amount' then (p->'week_amount'->>'pence')::bigint else week_amount_pence end,
      week_amount_of = case when p ? 'week_amount' then (p->'week_amount'->>'of')::date else week_amount_of end,
      last_week_closed = coalesce((p->>'closed_week')::date, last_week_closed),
      last_payday_done = coalesce((p->>'payday_done')::date, last_payday_done),
      payday_transfers = case when jsonb_typeof(p->'payday_transfers') = 'object' then p->'payday_transfers'
                              else payday_transfers end,
      last_week = case when jsonb_typeof(p->'last_week') = 'object' then p->'last_week' else last_week end,
      updated_at = now()
  where id;
  update portal.money_goals g
  set saved_pence = least(100000000, g.saved_pence + greatest(0, (a->>'pence')::bigint)), updated_at = now()
  from jsonb_array_elements(coalesce(p->'set_aside', '[]')) a
  where g.id = (a->>'goal')::bigint and g.held = 'account' and g.kind not in ('debt', 'recurring')
    and g.status = 'active';
  update portal.money_goals g
  set start_on = (a->>'on')::date, start_seen = true, updated_at = now()
  from jsonb_array_elements(coalesce(p->'goal_starts', '[]')) a
  where g.id = (a->>'goal')::bigint and g.kind = 'recurring' and g.status = 'active'
    and g.start_on is null and g.bill_id is null and a->>'on' is not null;
  update portal.money_goals g
  set bill_id = b.id, updated_at = now()
  from jsonb_array_elements(coalesce(p->'goal_bills', '[]')) a
  join portal.money_bills b on b.id = (a->>'bill')::bigint and b.status = 'active'
  where g.id = (a->>'goal')::bigint and g.kind = 'recurring' and g.status = 'active' and g.bill_id is null;
end;
$function$;
