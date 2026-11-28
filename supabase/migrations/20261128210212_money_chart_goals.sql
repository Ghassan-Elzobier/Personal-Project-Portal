-- Money, part 14: goals left out of the charts. On the Money page the owner can untick a
-- saving, put-by or regular-cost goal to see the forecast and the pay pie without it.
-- Only the charts change: the payday plan, the engine and Claude still count the goal,
-- so this is not the goal's status (pausing takes a goal out of the plan itself).
--
--   money_goals  gains in_charts (true unless the owner unticked it).
--
--   public.money_charts_without()             the ids of the goals left out, owner only.
--   public.money_set_chart_goal(goal, in)     ticks or unticks one goal; a null goal
--                                             puts every goal back in the charts.
--
-- Additive: the old code reads the budget as before and never sees the column.

alter table portal.money_goals
  add column in_charts boolean not null default true;

create function public.money_charts_without()
returns bigint[]
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  perform portal.require_money_owner();
  return coalesce((select array_agg(g.id order by g.position, g.id) from portal.money_goals g where not g.in_charts),
                  '{}');
end;
$function$;

create function public.money_set_chart_goal(p_goal bigint, p_in boolean)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  perform portal.require_money_owner();
  if p_in is null then
    raise exception 'Say whether the goal is in the charts.' using errcode = '22023';
  end if;
  if p_goal is null then
    update portal.money_goals set in_charts = true where not in_charts;
    return;
  end if;
  update portal.money_goals set in_charts = p_in where id = p_goal;
  if not found then
    raise exception 'No goal ''%''.', p_goal using errcode = 'P0002';
  end if;
end;
$function$;

revoke all on function public.money_charts_without() from public, anon;
grant execute on function public.money_charts_without() to authenticated, service_role;
revoke all on function public.money_set_chart_goal(bigint, boolean) from public, anon;
grant execute on function public.money_set_chart_goal(bigint, boolean) to authenticated, service_role;
