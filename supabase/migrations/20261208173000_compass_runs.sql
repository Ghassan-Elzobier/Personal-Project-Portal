-- Compass: scheduled runs, the events they read, and the one RPC that stores cards.
--
-- Vercel Cron calls /api/compass/run (vercel.json) with CRON_SECRET. The route has no
-- browser session, so it proves itself to the database with the Compass job key: a
-- key worked out from CRON_SECRET on the server, sent in the x-compass-job request
-- header, whose sha256 the owner registers once (job_keys, scope 'compass'). No new
-- secret, nothing in Vault, and a copy of the database holds no usable key.
--
-- What the key may do:
-- - Read as the owner, only inside a read-only transaction. PostgREST runs a stable
--   RPC read-only, so the run's reads (the same ones Today makes) see the owner's
--   data, while any write is refused by Postgres itself: a volatile RPC runs
--   read-write, where the key counts for nobody. Compass suggests and never writes
--   the owner's data (.claude/rules/compass.md), and the database holds it to that.
-- - Store Compass's own cards through compass_store_cards, and nothing else. A
--   member's session, the connector and the owner's own session are all refused there.
--
-- compass_events is a small queue: database triggers add a row when the gym session
-- finishes, a study session is logged (the end of a study block; the blocks themselves
-- live in Google Calendar, so a block passing changes no row) and Money raises a bill
-- alert. The next run reads the untaken rows and marks them taken when it stores its
-- cards, so a run soon after one of them refreshes the cards between the fixed times.
--
-- Expand only: a new table, new functions, a wider scope check, and two helpers
-- replaced with versions that behave the same for every caller without the key.

alter table portal.job_keys drop constraint job_keys_scope_check;
alter table portal.job_keys add constraint job_keys_scope_check
  check (scope in ('bank-sync', 'trolley', 'compass'));

create table portal.compass_events (
  id       bigint generated always as identity primary key,
  kind     text not null check (kind in ('gym-finished', 'study-logged', 'bill-alert')),
  subject  text not null check (subject ~ '^[a-z0-9:_-]{1,80}$'),
  at       timestamptz not null default now(),
  taken_at timestamptz
);
create index compass_events_untaken on portal.compass_events (id) where taken_at is null;
alter table portal.compass_events enable row level security;
revoke all on table portal.compass_events from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The job key (helpers, not callable through the API)
-- ---------------------------------------------------------------------------

-- Whether this request carries the registered Compass job key in x-compass-job.
create function portal.compass_job_key()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1 from portal.job_keys k
    where k.scope = 'compass'
      and k.key_hash = encode(pg_catalog.sha256(convert_to(
            nullif(current_setting('request.headers', true), '')::json ->> 'x-compass-job', 'UTF8')), 'hex')
  );
$function$;

-- The owner's account for a read by the Compass job: only in a read-only transaction,
-- so the key can never be used to change anything. Null otherwise.
create function portal.compass_job_account()
returns uuid
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when current_setting('transaction_read_only') = 'on' and portal.compass_job_key()
      then (select m.account_id from portal.members m where m.role = 'owner' order by m.account_id limit 1)
  end;
$function$;

revoke all on function portal.compass_job_key() from public, anon, authenticated;
revoke all on function portal.compass_job_account() from public, anon, authenticated;

-- The caller of a task, life or study RPC: unchanged for a session or a connector
-- token, and with neither the Compass job's read-only owner.
create or replace function portal.task_caller(p_access_hash text)
returns uuid
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when p_access_hash is null then coalesce(auth.uid(), portal.compass_job_account())
    else (select t.account_id from portal.mcp_tokens t
          where t.access_hash = p_access_hash and t.access_expires_at > now())
  end;
$function$;

-- The owner, from a browser session, or the Compass job reading (read-only). It still
-- takes no connector token, so the Claude connector can never pass it.
create or replace function portal.require_money_owner()
returns void
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(coalesce(auth.uid(), portal.compass_job_account())), false) then
    raise exception 'Only the owner can use Money.' using errcode = '42501';
  end if;
end;
$function$;

-- ---------------------------------------------------------------------------
-- Events: rows the next run reads
-- ---------------------------------------------------------------------------

create function portal.compass_event_gym()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.finished_at is not null and (tg_op = 'INSERT' or old.finished_at is null) then
    insert into portal.compass_events (kind, subject) values ('gym-finished', 'gym:' || new.day::text);
  end if;
  return null;
end;
$function$;

create function portal.compass_event_study()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  insert into portal.compass_events (kind, subject) values ('study-logged', 'task:' || new.task_gid::text);
  return null;
end;
$function$;

create function portal.compass_event_bill()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.kind in ('new-bill', 'price-rise', 'missed-bill') then
    insert into portal.compass_events (kind, subject) values ('bill-alert', 'alert:' || new.id::text);
  end if;
  return null;
end;
$function$;

revoke all on function portal.compass_event_gym() from public, anon, authenticated;
revoke all on function portal.compass_event_study() from public, anon, authenticated;
revoke all on function portal.compass_event_bill() from public, anon, authenticated;

create trigger compass_gym_finished
  after insert or update of finished_at on portal.gym_sessions
  for each row execute function portal.compass_event_gym();
create trigger compass_study_logged
  after insert on portal.task_comments
  for each row execute function portal.compass_event_study();
create trigger compass_bill_alert
  after insert on portal.money_alerts
  for each row execute function portal.compass_event_bill();

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- What a run needs beside the snapshot: the cards made in the last 60 days, each with
-- when it was made and whether it is still open on p_today (for cooldowns, the budget
-- and de-duplication), and the events not yet taken, oldest first. The Compass job
-- (read-only) or the owner's session; never the connector or a member.
create function public.compass_run_read(p_today date)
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
               'open', c.dismissed_at is null and c.acted_at is null and c.expires_at > p_today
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

-- Stores a run's cards, at most 3, into compass_cards alone. A card whose dedupe key
-- is already stored is skipped, not an error, so the same run twice stores nothing
-- new. Marks the events up to p_events_upto as taken. Returns how many cards were
-- stored. Only the scheduled run, with the Compass job key, may call it.
create function public.compass_store_cards(p_cards jsonb, p_events_upto bigint default null)
returns integer
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_stored integer;
begin
  -- The run has no session: a member's or the owner's session sending the key is still that person.
  if auth.uid() is not null or not portal.compass_job_key() then
    raise exception 'Only the scheduled Compass run can store cards.' using errcode = '42501';
  end if;
  if p_cards is null or jsonb_typeof(p_cards) <> 'array' or jsonb_array_length(p_cards) > 3 then
    raise exception 'Give at most 3 cards.' using errcode = '22023';
  end if;

  insert into portal.compass_cards
    (signal_id, kind, space, text, why, confidence, evidence_ids, action_op, action_args, expires_at, dedupe)
  select c->>'signal_id', c->>'kind', c->>'space', c->>'text', c->>'why', (c->>'confidence')::numeric,
         coalesce(array(select jsonb_array_elements_text(coalesce(c->'evidence_ids', '[]'::jsonb))), '{}'),
         c->>'action_op', coalesce(c->'action_args', '{}'::jsonb), (c->>'expires_at')::date, c->>'dedupe'
  from jsonb_array_elements(p_cards) c
  on conflict (dedupe) do nothing;
  get diagnostics v_stored = row_count;

  if p_events_upto is not null then
    update portal.compass_events set taken_at = now() where taken_at is null and id <= p_events_upto;
  end if;
  delete from portal.compass_events where taken_at < now() - interval '30 days';
  update portal.job_keys set last_used_at = now() where scope = 'compass';
  return v_stored;
end;
$function$;

-- Whether the Compass job key with this sha256 is registered: the owner's page shows
-- Register until it is. The owner's session only.
create function public.compass_job_registered(p_hash text)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(auth.uid()), false) then
    raise exception 'Only the owner can see this.' using errcode = '42501';
  end if;
  return exists (select 1 from portal.job_keys where scope = 'compass' and key_hash = p_hash);
end;
$function$;

revoke all on function public.compass_run_read(date) from public;
revoke all on function public.compass_store_cards(jsonb, bigint) from public;
revoke all on function public.compass_job_registered(text) from public, anon;
-- The scheduled run calls with the anon key and the job key's header.
grant execute on function public.compass_run_read(date) to anon, authenticated;
grant execute on function public.compass_store_cards(jsonb, bigint) to anon;
grant execute on function public.compass_job_registered(text) to authenticated;
