-- Compass: web push for urgent cards, from the installed portal.
--
-- A bill going out soon or food best eaten today reaches the owner's phone as a
-- notification; every card stays in the inbox too, so nothing depends on push. The
-- owner turns it on with a tap on /compass, and off again with one more.
--
-- The VAPID key pair is made on the first opt-in, on the server. Its public half is
-- kept plain (the browser needs it to subscribe); its private half is sealed with
-- AES-256-GCM under a key worked out from CRON_SECRET (src/lib/compass/push.ts), so a
-- copy of the database holds no usable key, and there is no new secret to set.
--
-- A push subscription lets whoever holds it notify the owner's phone, so:
-- - only the owner's session saves or removes one, and turning push off forgets them all;
-- - the scheduled run reads them only in a read-only transaction (compass_push_read,
--   with the Compass job key), and writes only through two job-only RPCs: claiming a
--   push before it is sent (compass_push_claim, which also holds the daily cap and
--   never sends the same card twice) and dropping a subscription the push service
--   says is gone (compass_push_gone);
-- - a mentor, the Claude connector and any other key are refused everywhere.
--
-- Push switches are counted (turned on, turned off) for Compass's metrics:
-- compass_metrics is replaced with one that adds them, and the pushes sent, when the
-- caller asks with p_push. Counts only, as before.
--
-- Expand only: new tables and functions, and compass_metrics replaced by one that
-- answers its old callers exactly as before.

create table portal.compass_push_keys (
  id             boolean primary key default true check (id),
  public_key     text not null check (public_key ~ '^[A-Za-z0-9_-]{80,100}$'),
  sealed_private text not null check (length(sealed_private) between 20 and 400),
  created_at     timestamptz not null default now()
);

create table portal.compass_push_subscriptions (
  id         bigint generated always as identity primary key,
  endpoint   text not null unique check (endpoint ~ '^https://[^\s]+$' and length(endpoint) <= 1000),
  p256dh     text not null check (p256dh ~ '^[A-Za-z0-9_=-]{40,200}$'),
  auth       text not null check (auth ~ '^[A-Za-z0-9_=-]{8,64}$'),
  created_at timestamptz not null default now()
);

-- Each push sent (claimed just before sending), by the card's dedupe key: one push a
-- card, and the day in the owner's time zone for the daily cap.
create table portal.compass_pushes (
  id     bigint generated always as identity primary key,
  dedupe text not null unique check (length(dedupe) between 1 and 120),
  kind   text not null check (kind in ('bill', 'food')),
  day    date not null,
  at     timestamptz not null default now()
);
create index compass_pushes_day on portal.compass_pushes (day);

-- The owner turning push on or off: counted in Compass's metrics, nothing else kept.
create table portal.compass_push_switches (
  id     bigint generated always as identity primary key,
  turned text not null check (turned in ('on', 'off')),
  at     timestamptz not null default now()
);

alter table portal.compass_push_keys enable row level security;
alter table portal.compass_push_subscriptions enable row level security;
alter table portal.compass_pushes enable row level security;
alter table portal.compass_push_switches enable row level security;
revoke all on table portal.compass_push_keys from public, anon, authenticated;
revoke all on table portal.compass_push_subscriptions from public, anon, authenticated;
revoke all on table portal.compass_pushes from public, anon, authenticated;
revoke all on table portal.compass_push_switches from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reads
-- ---------------------------------------------------------------------------

-- What sending needs: the key pair (private half sealed), the subscriptions, and the
-- pushes sent on p_today and in the last 60 days. The owner's session, or the
-- Compass job reading (read-only); never the connector, a member or another key.
create function public.compass_push_read(p_today date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(coalesce(auth.uid(), portal.compass_job_account())), false) then
    raise exception 'Only the owner can read this.' using errcode = '42501';
  end if;
  if p_today is null then
    raise exception 'Give the day.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'public_key', (select k.public_key from portal.compass_push_keys k),
    'sealed_private', (select k.sealed_private from portal.compass_push_keys k),
    'subscriptions', coalesce((
      select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth) order by s.id)
      from portal.compass_push_subscriptions s
    ), '[]'::jsonb),
    'sent_today', (select count(*)::int from portal.compass_pushes p where p.day = p_today),
    'sent', coalesce((
      select jsonb_agg(p.dedupe order by p.id) from portal.compass_pushes p where p.day >= p_today - 60
    ), '[]'::jsonb));
end;
$function$;

-- ---------------------------------------------------------------------------
-- The owner's switch
-- ---------------------------------------------------------------------------

-- Keeps a new key pair, made on the first opt-in (or when the old one can no longer be
-- unsealed). Subscriptions made with the old pair stop working, so they are forgotten.
-- The owner's session only.
create function public.compass_push_keys_set(p_public text, p_sealed text)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(auth.uid()), false) then
    raise exception 'Only the owner can set up push.' using errcode = '42501';
  end if;
  -- A WHERE clause, as pg-safeupdate requires of every delete through the API.
  delete from portal.compass_push_subscriptions where id is not null;
  insert into portal.compass_push_keys (id, public_key, sealed_private) values (true, p_public, p_sealed)
  on conflict (id) do update
    set public_key = excluded.public_key, sealed_private = excluded.sealed_private, created_at = now();
end;
$function$;

-- Saves this phone's subscription, and counts push turned on when it was off. The
-- owner's session only, and only once the key pair exists.
create function public.compass_push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_was_on boolean;
begin
  if not coalesce(portal.is_owner(auth.uid()), false) then
    raise exception 'Only the owner can turn on push.' using errcode = '42501';
  end if;
  if not exists (select 1 from portal.compass_push_keys) then
    raise exception 'Push is not set up yet.' using errcode = '22023';
  end if;
  v_was_on := exists (select 1 from portal.compass_push_subscriptions);
  insert into portal.compass_push_subscriptions (endpoint, p256dh, auth) values (p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth;
  if not v_was_on then
    insert into portal.compass_push_switches (turned) values ('on');
  end if;
end;
$function$;

-- Turns push off: forgets every subscription, and counts the opt-out when push was on.
-- The owner's session only.
create function public.compass_push_unsubscribe()
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_gone integer;
begin
  if not coalesce(portal.is_owner(auth.uid()), false) then
    raise exception 'Only the owner can turn off push.' using errcode = '42501';
  end if;
  -- A WHERE clause, as pg-safeupdate requires of every delete through the API.
  delete from portal.compass_push_subscriptions where id is not null;
  get diagnostics v_gone = row_count;
  if v_gone > 0 then
    insert into portal.compass_push_switches (turned) values ('off');
  end if;
end;
$function$;

-- ---------------------------------------------------------------------------
-- The scheduled run (the Compass job key, no session)
-- ---------------------------------------------------------------------------

-- Claims one push before it is sent: true when the card has never been pushed and
-- fewer than 2 have gone out on p_day (the owner's day), false otherwise.
create function public.compass_push_claim(p_dedupe text, p_kind text, p_day date)
returns boolean
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is not null or not portal.compass_job_key() then
    raise exception 'Only the scheduled Compass run can send a push.' using errcode = '42501';
  end if;
  if p_dedupe is null or p_kind is null or p_day is null then
    raise exception 'Give the card, its kind and the day.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('portal.compass_pushes'));
  if exists (select 1 from portal.compass_pushes where dedupe = p_dedupe)
     or (select count(*) from portal.compass_pushes where day = p_day) >= 2 then
    return false;
  end if;
  insert into portal.compass_pushes (dedupe, kind, day) values (p_dedupe, p_kind, p_day);
  delete from portal.compass_pushes where day < p_day - 90;
  return true;
end;
$function$;

-- Forgets a subscription the push service answered 404 or 410 for. Not an opt-out.
create function public.compass_push_gone(p_endpoint text)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is not null or not portal.compass_job_key() then
    raise exception 'Only the scheduled Compass run can drop a subscription.' using errcode = '42501';
  end if;
  delete from portal.compass_push_subscriptions where endpoint = p_endpoint;
end;
$function$;

revoke all on function public.compass_push_read(date) from public;
revoke all on function public.compass_push_keys_set(text, text) from public, anon;
revoke all on function public.compass_push_subscribe(text, text, text) from public, anon;
revoke all on function public.compass_push_unsubscribe() from public, anon;
revoke all on function public.compass_push_claim(text, text, date) from public, authenticated;
revoke all on function public.compass_push_gone(text) from public, authenticated;
-- The scheduled run calls with the anon key and the job key's header.
grant execute on function public.compass_push_read(date) to anon, authenticated;
grant execute on function public.compass_push_keys_set(text, text) to authenticated;
grant execute on function public.compass_push_subscribe(text, text, text) to authenticated;
grant execute on function public.compass_push_unsubscribe() to authenticated;
grant execute on function public.compass_push_claim(text, text, date) to anon;
grant execute on function public.compass_push_gone(text) to anon;

-- ---------------------------------------------------------------------------
-- Compass's metrics, with push
-- ---------------------------------------------------------------------------

-- As 20261208200000_compass_metrics.sql, and with p_push the window's push counts:
-- times turned on, times turned off (the opt-outs) and pushes sent. Without p_push the
-- answer is exactly as before, so the brief's older script reads it unchanged.
drop function public.compass_metrics(text, date, integer);
create function public.compass_metrics(p_key text, p_today date, p_days integer default 28, p_push boolean default false)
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

revoke all on function public.compass_metrics(text, date, integer, boolean) from public;
-- The brief's script calls with the anon key and the metrics key as an argument.
grant execute on function public.compass_metrics(text, date, integer, boolean) to anon, authenticated;
