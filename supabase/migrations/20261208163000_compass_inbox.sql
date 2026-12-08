-- Compass: the inbox for its cards and the owner's answers to them.
--
-- Compass suggests and the owner acts. Each card is one suggestion: a signal the code
-- found (signal_id), what kind of card it is (notify, question or review), the space
-- it belongs to, what it says and why, how sure the code is, the ids of the rows it
-- rests on, and the existing operation a tap would run (action_op and action_args).
-- The model never writes data: a tap runs the portal's own server code.
--
-- Modelled on money_alerts: a dedupe key, unique, so the same suggestion raised twice
-- is one card, and dismissed_at, so a dismissed card stays out of the list. A card
-- also leaves the list once acted on, while snoozed (until snoozed_until), and from
-- expires_at on. Every answer is kept in compass_feedback, so later runs know what
-- was acted on, snoozed, dismissed, or wanted less of.
--
-- Dates come from the caller (p_today, from src/lib/dates/clock.ts), never
-- current_date, which is UTC on Supabase. Cards are the owner's alone: every RPC
-- checks for the owner first, and there is no connector route yet.
--
-- New tables and new RPCs only: the deployment still serving never calls them.

create table portal.compass_cards (
  id            bigint generated always as identity primary key,
  signal_id     text not null check (signal_id ~ '^[a-z0-9-]{1,60}$'),
  kind          text not null check (kind in ('notify', 'question', 'review')),
  space         text not null check (space ~ '^[a-z0-9-]{1,40}$'),
  text          text not null check (length(trim(text)) between 1 and 300),
  why           text not null check (length(trim(why)) between 1 and 500),
  confidence    numeric(3, 2) not null check (confidence between 0 and 1),
  evidence_ids  text[] not null default '{}' check (cardinality(evidence_ids) <= 20),
  action_op     text check (action_op is null or action_op ~ '^[a-z0-9_.-]{1,80}$'),
  action_args   jsonb not null default '{}'
                check (jsonb_typeof(action_args) = 'object' and pg_column_size(action_args) < 4096),
  created_at    timestamptz not null default now(),
  -- The first day the card no longer shows.
  expires_at    date not null,
  dedupe        text not null unique check (length(dedupe) between 3 and 120),
  snoozed_until date,
  acted_at      timestamptz,
  dismissed_at  timestamptz
);

create table portal.compass_feedback (
  id      bigint generated always as identity primary key,
  card_id bigint not null references portal.compass_cards (id) on delete cascade,
  outcome text not null check (outcome in ('acted', 'snoozed', 'dismissed', 'less_like_this')),
  reason  text check (reason is null or reason ~ '^[a-z0-9_]{1,40}$'),
  at      timestamptz not null default now()
);
create index compass_feedback_card on portal.compass_feedback (card_id);

alter table portal.compass_cards enable row level security;
alter table portal.compass_feedback enable row level security;
revoke all on table portal.compass_cards from public, anon, authenticated;
revoke all on table portal.compass_feedback from public, anon, authenticated;

-- The cards still open on p_today, oldest first.
create function public.compass_open_cards(p_today date)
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
      and c.expires_at > p_today
      and (c.snoozed_until is null or c.snoozed_until <= p_today)
  ), '[]'::jsonb);
end;
$function$;

-- Records the owner's answer to a card: acted closes it, dismissed and less_like_this
-- dismiss it, each with an optional reason category. Snoozing has its own RPC, as it
-- needs a day. Returns false, recording nothing, for a card already acted on or
-- dismissed, so a second tap is harmless.
create function public.compass_record_feedback(p_card bigint, p_outcome text, p_reason text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_card portal.compass_cards;
begin
  perform portal.require_task_owner(null);
  if p_outcome is null or p_outcome not in ('acted', 'dismissed', 'less_like_this') then
    raise exception 'Record acted, dismissed or less_like_this; snooze with compass_snooze.' using errcode = '22023';
  end if;
  select * into v_card from portal.compass_cards c where c.id = p_card for update;
  if not found then
    raise exception 'That card no longer exists.' using errcode = 'P0002';
  end if;
  if v_card.acted_at is not null or v_card.dismissed_at is not null then
    return false;
  end if;

  insert into portal.compass_feedback (card_id, outcome, reason) values (p_card, p_outcome, p_reason);
  if p_outcome = 'acted' then
    update portal.compass_cards set acted_at = now() where id = p_card;
  else
    update portal.compass_cards set dismissed_at = now() where id = p_card;
  end if;
  return true;
end;
$function$;

-- Hides a card until p_until, a day after the caller's p_today, and records the snooze.
-- Returns false, recording nothing, for a card already acted on or dismissed.
create function public.compass_snooze(p_card bigint, p_until date, p_today date, p_reason text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_card portal.compass_cards;
begin
  perform portal.require_task_owner(null);
  if p_today is null or p_until is null or p_until <= p_today then
    raise exception 'Snooze until a day after today.' using errcode = '22023';
  end if;
  select * into v_card from portal.compass_cards c where c.id = p_card for update;
  if not found then
    raise exception 'That card no longer exists.' using errcode = 'P0002';
  end if;
  if v_card.acted_at is not null or v_card.dismissed_at is not null then
    return false;
  end if;

  insert into portal.compass_feedback (card_id, outcome, reason) values (p_card, 'snoozed', p_reason);
  update portal.compass_cards set snoozed_until = p_until where id = p_card;
  return true;
end;
$function$;

revoke all on function public.compass_open_cards(date) from public, anon;
revoke all on function public.compass_record_feedback(bigint, text, text) from public, anon;
revoke all on function public.compass_snooze(bigint, date, date, text) from public, anon;
grant execute on function public.compass_open_cards(date) to authenticated;
grant execute on function public.compass_record_feedback(bigint, text, text) to authenticated;
grant execute on function public.compass_snooze(bigint, date, date, text) to authenticated;
