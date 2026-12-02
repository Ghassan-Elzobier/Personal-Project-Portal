-- Money's month comes from the app's clock, as money_budget's does (p_month_start),
-- not from the database's current_date. Read with current_date, "November so far"
-- became "December so far" on 1 December while the rest of the page, and the tests'
-- fixed clock, still said November.
--
-- Expand, then contract: money_read(p_month_start) is new beside money_read(), which
-- now asks it for current_date's month, so a deployment still serving keeps working.
-- A later pull request drops money_read() once nothing calls it.

create or replace function public.money_read(p_month_start date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_ok timestamptz;
  v_ok_run bigint;
  v_month date := date_trunc('month', coalesce(p_month_start, current_date))::date;
begin
  perform portal.require_money_owner();
  select max(finished_at), max(id) into v_ok, v_ok_run from portal.bank_sync_runs where outcome = 'ok';
  return jsonb_build_object(
    'settings', (select jsonb_build_object('buffer_pence', buffer_pence, 'buffer_from', buffer_from,
                   'payday_rule', payday_rule, 'claude_access', claude_access) from portal.money_settings where id),
    'connection', (select jsonb_build_object('provider', provider, 'status', status, 'last_data_at', last_data_at,
                     'created_at', created_at) from portal.bank_connections where provider = 'lunchflow'),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'kind', a.kind, 'last4', a.last4,
               'currency', a.currency, 'in_safe', a.in_safe, 'hidden', a.hidden,
               'balance', (select jsonb_build_object('pence', b.pence, 'at', b.at, 'kind', b.kind)
                           from portal.bank_balances b where b.account_id = a.id order by b.at desc limit 1))
             order by a.id)
      from portal.bank_accounts a join portal.bank_connections c on c.id = a.connection_id
      where c.provider = 'lunchflow'), '[]'),
    'last_sync', (select jsonb_build_object('trigger', trigger, 'started_at', started_at, 'finished_at', finished_at,
                    'outcome', outcome, 'error_code', error_code)
                  from portal.bank_sync_runs order by started_at desc, id desc limit 1),
    'last_ok', v_ok,
    'failures', (select count(*) from portal.bank_sync_runs where outcome = 'failed' and id > coalesce(v_ok_run, 0)),
    'sync_key', (select jsonb_build_object('created_at', created_at, 'last_used_at', last_used_at)
                 from portal.job_keys where scope = 'bank-sync' order by created_at desc limit 1),
    'month', v_month,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'key', c.key, 'name', c.name, 'kind', c.kind,
               'budget_pence', c.budget_pence, 'position', c.position,
               'out_pence', coalesce((select -sum(t.pence) from portal.bank_transactions t
                                      where t.category_id = c.id and t.pence < 0 and t.made_on >= v_month), 0),
               'in_pence', coalesce((select sum(t.pence) from portal.bank_transactions t
                                     where t.category_id = c.id and t.pence > 0 and t.made_on >= v_month), 0))
             order by c.position, c.id)
      from portal.money_categories c), '[]'),
    'unsorted', (select count(*) from portal.bank_transactions where category_id is null and made_on >= v_month),
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'field', r.field, 'pattern', r.pattern,
               'category', (select key from portal.money_categories where id = r.category_id),
               'watch', r.watch, 'position', r.position) order by r.position, r.id)
      from portal.money_rules r), '[]'),
    'alerts', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'raised_at', a.raised_at, 'detail', a.detail,
               'payment', (select jsonb_build_object('made_on', t.made_on, 'pence', t.pence,
                                                     'name', coalesce(t.counterparty, t.description))
                           from portal.bank_transactions t where a.kind = 'watched' and t.id = a.subject_id))
             order by a.raised_at desc)
      from portal.money_alerts a where a.dismissed_at is null), '[]')
  );
end;
$function$;

create or replace function public.money_read()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  perform portal.require_money_owner();
  return public.money_read(date_trunc('month', current_date)::date);
end;
$function$;

revoke all on function public.money_read(date) from public, anon;
grant execute on function public.money_read(date) to authenticated, service_role;
