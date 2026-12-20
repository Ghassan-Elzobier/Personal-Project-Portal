-- Compass: a card closes by itself once its reason has passed (#422).
--
-- A card used to leave the list only when the owner tapped it or its day ran out. Done
-- another way (the recall from Study, the session logged, the block moved on the
-- Schedule), it stayed up all day, kept one of the three slots, and counted as
-- ignored. Now each run asks its signals again (settleable in src/lib/compass/collect.ts)
-- and settles the open cards whose signal no longer proposes them: settled_at is set,
-- and the card leaves the list and frees its slot.
--
-- Settling changes only Compass's own card table, and only the scheduled run, with the
-- Compass job key and no session, may do it, as with compass_store_cards. It never
-- touches a card the owner answered: acted on or dismissed cards stay as they are.
--
-- Expand only: a new nullable column, a new RPC, and three RPCs replaced with the same
-- arguments and the same answers plus the settled state, so the deployment still
-- serving keeps working (it never settles, and settled_at stays null).

alter table portal.compass_cards add column settled_at timestamptz;

-- As 20261208163000_compass_inbox.sql, and a settled card is no longer listed.
create or replace function public.compass_open_cards(p_today date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  perform portal.require_task_owner(null);
  if p_today is null then
    raise exception 'Give the day.' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'signal_id', c.signal_id, 'kind', c.kind, 'space', c.space,
             'text', c.text, 'why', c.why, 'confidence', c.confidence,
             'evidence_ids', to_jsonb(c.evidence_ids), 'action_op', c.action_op,
             'action_args', c.action_args, 'created_at', c.created_at, 'expires_at', c.expires_at)
           order by c.created_at, c.id)
    from portal.compass_cards c
    where c.dismissed_at is null
      and c.acted_at is null
      and c.settled_at is null
      and c.expires_at > p_today
      and (c.snoozed_until is null or c.snoozed_until <= p_today)
  ), '[]'::jsonb);
end;
$function$;

-- As 20261208173000_compass_runs.sql, and a settled card is no longer open, so the
-- run's budget counts its slot as free.
create or replace function public.compass_run_read(p_today date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(coalesce(auth.uid(), portal.compass_job_account())), false) then
    raise exception 'Only the owner can read Compass.' using errcode = '42501';
  end if;
  if p_today is null then
    raise exception 'Give the day.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'known', coalesce((
      select jsonb_agg(jsonb_build_object(
               'signal_id', c.signal_id, 'dedupe', c.dedupe, 'created_at', c.created_at,
               'open', c.dismissed_at is null and c.acted_at is null and c.settled_at is null
                       and c.expires_at > p_today
                       and (c.snoozed_until is null or c.snoozed_until <= p_today))
             order by c.created_at, c.id)
      from portal.compass_cards c
      where c.created_at >= (p_today - 60)::timestamptz
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'subject', e.subject, 'at', e.at) order by e.id)
      from (select * from portal.compass_events where taken_at is null order by id limit 50) e
    ), '[]'::jsonb));
end;
$function$;

-- Settles the cards with these dedupe keys whose reason has passed: sets settled_at on
-- those not acted on, dismissed or settled already, and leaves every other card alone.
-- Returns how many it settled. Only the scheduled run, with the Compass job key and no
-- session, may call it.
create function public.compass_settle_cards(p_dedupes text[])
returns integer
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_settled integer;
begin
  -- The run has no session: a member's or the owner's session sending the key is still that person.
  if auth.uid() is not null or not portal.compass_job_key() then
    raise exception 'Only the scheduled Compass run can settle cards.' using errcode = '42501';
  end if;
  if p_dedupes is null or cardinality(p_dedupes) > 50 then
    raise exception 'Give at most 50 dedupe keys.' using errcode = '22023';
  end if;

  update portal.compass_cards c
  set settled_at = now()
  where c.dedupe = any (p_dedupes)
    and c.acted_at is null
    and c.dismissed_at is null
    and c.settled_at is null;
  get diagnostics v_settled = row_count;
  return v_settled;
end;
$function$;

revoke all on function public.compass_settle_cards(text[]) from public;
-- The scheduled run calls with the anon key and the job key's header.
grant execute on function public.compass_settle_cards(text[]) to anon;

-- As 20261208230000_compass_push.sql, and each signal's count of cards settled, when it has any.
create or replace function public.compass_metrics(p_key text, p_today date, p_days integer default 28, p_push boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_from  timestamptz;
  v_to    timestamptz;
  v_month date;
  v_out   jsonb;
begin
  -- A session sending the key is still that person.
  if auth.uid() is not null or p_key is null then
    raise exception 'Only the Compass metrics key can read these counts.' using errcode = '42501';
  end if;
  update portal.job_keys
  set last_used_at = now()
  where key_hash = encode(pg_catalog.sha256(convert_to(p_key, 'UTF8')), 'hex') and scope = 'compass-metrics';
  if not found then
    raise exception 'That key is not allowed here.' using errcode = '42501';
  end if;
  if p_today is null or p_days is null or p_days not between 1 and 90 then
    raise exception 'Give the day and a window of 1 to 90 days.' using errcode = '22023';
  end if;

  v_to := (p_today + 1)::timestamptz;
  v_from := (p_today + 1 - p_days)::timestamptz;
  v_month := date_trunc('month', p_today)::date;

  v_out := jsonb_build_object(
    'days', p_days,
    'signals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'signal_id', s.signal_id,
               'shown', s.shown,
               'acted', s.acted,
               'snoozed', s.snoozed,
               'dismissed', s.dismissed,
               'less_like_this', s.less_like_this,
               'reasons', jsonb_build_object(
                 'not_useful', s.not_useful, 'wrong', s.wrong, 'bad_timing', s.bad_timing, 'other', s.other))
             -- Only a signal with settled cards says so: the rest answer exactly as before.
             || case when s.settled > 0 then jsonb_build_object('settled', s.settled) else '{}'::jsonb end
             order by s.signal_id)
      from (
        select c.signal_id,
               count(*)::int as shown,
               count(*) filter (where c.acted_at is not null)::int as acted,
               count(*) filter (where f.snoozed)::int as snoozed,
               count(*) filter (where f.dismissed)::int as dismissed,
               count(*) filter (where f.less)::int as less_like_this,
               count(*) filter (where c.settled_at is not null)::int as settled,
               coalesce(sum(f.not_useful), 0)::int as not_useful,
               coalesce(sum(f.wrong), 0)::int as wrong,
               coalesce(sum(f.bad_timing), 0)::int as bad_timing,
               coalesce(sum(f.other), 0)::int as other
        from portal.compass_cards c
        left join lateral (
          select bool_or(fb.outcome = 'snoozed') as snoozed,
                 bool_or(fb.outcome = 'dismissed') as dismissed,
                 bool_or(fb.outcome = 'less_like_this') as less,
                 count(*) filter (where fb.reason = 'not_useful') as not_useful,
                 count(*) filter (where fb.reason = 'wrong') as wrong,
                 count(*) filter (where fb.reason = 'bad_timing') as bad_timing,
                 count(*) filter (where fb.reason is not null
                                    and fb.reason not in ('not_useful', 'wrong', 'bad_timing')) as other
          from portal.compass_feedback fb
          where fb.card_id = c.id
        ) f on true
        where c.created_at >= v_from and c.created_at < v_to
        group by c.signal_id
      ) s
    ), '[]'::jsonb),
    'month_spend_usd', (
      select round(coalesce(sum(sp.cost_usd), 0), 2) from portal.compass_spend sp where sp.month = v_month),
    'month_model_runs', (
      select count(*)::int from portal.compass_spend sp where sp.month = v_month and sp.outcome = 'used'),
    'month_code_runs', (
      select count(*)::int from portal.compass_spend sp where sp.month = v_month and sp.outcome <> 'used'));

  if coalesce(p_push, false) then
    v_out := v_out || jsonb_build_object('push', jsonb_build_object(
      'turned_on', (select count(*)::int from portal.compass_push_switches w
                    where w.turned = 'on' and w.at >= v_from and w.at < v_to),
      'turned_off', (select count(*)::int from portal.compass_push_switches w
                     where w.turned = 'off' and w.at >= v_from and w.at < v_to),
      'sent', (select count(*)::int from portal.compass_pushes p
               where p.day >= p_today + 1 - p_days and p.day <= p_today)));
  end if;
  return v_out;
end;
$function$;
