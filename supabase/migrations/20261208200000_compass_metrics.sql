-- Compass: scrubbed counts per signal, for R&D and the factory's weekly metrics.
--
-- R&D researches how Compass should improve (the `compass` focus, src/lib/rnd/foci.ts),
-- and /improve-factory proposes retiring a signal the owner rarely acts on. Both read
-- only what compass_metrics returns: for each signal id, how many cards it showed in a
-- recent window and what became of them (acted, snoozed, dismissed, less like this,
-- and dismiss reasons by category), plus the month's composer spend and how many
-- composer calls had their cards used or fell back to the code's. Never card text,
-- `why`, evidence ids, action args, dedupe keys or exact times.
--
-- It takes a key with its own scope in job_keys ('compass-metrics'), checked as
-- portal.require_job checks the Money sync key: hashed here, so a copy of the database
-- holds no usable key. Unlike require_job there is no fallback to a session: the key
-- can read these counts and nothing else, and nothing else can read them this way.
-- The owner makes the key once on /compass ("Let R&D see Compass's counts"), and it
-- goes into the GitHub Actions secret COMPASS_METRICS_KEY.
--
-- Expand only: a wider scope check and three new functions.

alter table portal.job_keys drop constraint job_keys_scope_check;
alter table portal.job_keys add constraint job_keys_scope_check
  check (scope in ('bank-sync', 'trolley', 'compass', 'compass-metrics'));

-- Counts per signal for the p_days days up to p_today (cards made in the window, and
-- what the owner did with them), and the composer's month so far. Only the
-- compass-metrics key, with no session: the owner, a member, the connector, the
-- Compass job key and any other key are all refused.
create function public.compass_metrics(p_key text, p_today date, p_days integer default 28)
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

  return jsonb_build_object(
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
             order by s.signal_id)
      from (
        select c.signal_id,
               count(*)::int as shown,
               count(*) filter (where c.acted_at is not null)::int as acted,
               count(*) filter (where f.snoozed)::int as snoozed,
               count(*) filter (where f.dismissed)::int as dismissed,
               count(*) filter (where f.less)::int as less_like_this,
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
end;
$function$;

-- Whether R&D's key is registered, and when it last read: for the owner's row on
-- /compass. The owner's session only.
create function public.compass_metrics_key()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(auth.uid()), false) then
    raise exception 'Only the owner can see this.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_build_object('registered', true, 'last_used_at', k.last_used_at)
    from portal.job_keys k where k.scope = 'compass-metrics'
    order by k.created_at desc limit 1
  ), jsonb_build_object('registered', false, 'last_used_at', null));
end;
$function$;

-- Stops R&D reading the counts: forgets its key. The owner's session only.
create function public.compass_metrics_key_forget()
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(auth.uid()), false) then
    raise exception 'Only the owner can do this.' using errcode = '42501';
  end if;
  delete from portal.job_keys where scope = 'compass-metrics';
end;
$function$;

revoke all on function public.compass_metrics(text, date, integer) from public;
revoke all on function public.compass_metrics_key_forget() from public, anon;
grant execute on function public.compass_metrics_key_forget() to authenticated;
revoke all on function public.compass_metrics_key() from public, anon;
-- The brief's script calls with the anon key and the metrics key as an argument.
grant execute on function public.compass_metrics(text, date, integer) to anon, authenticated;
grant execute on function public.compass_metrics_key() to authenticated;
