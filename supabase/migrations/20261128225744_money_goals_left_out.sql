-- Money, part 15: a goal the owner unticks is left out of everything (issue #262), not
-- just the charts as in part 14. The tick stays in money_goals.in_charts (kept by that
-- name so the running code keeps working while CI migrates). The budget now carries it,
-- so the page, Today, the engine and Claude read it from one place and leave the goal
-- out of the plan (src/lib/money/left-out.ts). money_charts_without() still answers the
-- owner's page.
--
-- Expand only: a goal's JSON gains in_charts, only when false, so a goal that is in
-- reads as before.

-- As part 13 left it, plus in_charts: false for a goal the owner left out.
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
  end
  || case when g.in_charts then '{}'::jsonb else jsonb_build_object('in_charts', false) end;
$function$;
revoke all on function portal.money_goal_json(portal.money_goals, boolean) from public, anon, authenticated;
