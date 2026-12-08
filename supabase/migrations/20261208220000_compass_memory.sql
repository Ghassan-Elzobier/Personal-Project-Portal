-- Compass: its memory, the watches the owner sets, and the nightly reflection's batches.
--
-- Memory is a few short facts Compass learned from the owner's answers to its cards
-- ("Usually leaves recall review cards on Sundays"). Each fact has an evidence key,
-- worked out by code from what it rests on (signal:pattern:weekday), a source line
-- written by code (how many answers, which days), and a day it is forgotten. Only the
-- nightly reflection writes facts, through compass_batch_collected; the owner reads,
-- edits and deletes them on /compass/memory. A deleted fact leaves a tombstone of its
-- key, and the reflection never stores a fact under a tombstoned key again. A fact the
-- owner edited keeps the owner's words: the reflection may only keep it for longer.
--
-- Watches are rules the owner picks from a short list (protein below target for some
-- days, no gym for some days, many recall cards ready), each with a number. Code checks
-- them over the run's snapshot; the model never makes one.
--
-- The nightly reflection is two Vercel Cron calls (vercel.json): one in the evening
-- sends the recent answers to the Message Batches API and records the batch here with
-- the most it can cost (reserved_usd), one the next morning collects it. Until it is
-- collected the reservation counts in compass_spend_month, so the $20 cap holds while a
-- batch is out; collection replaces it with what the batch really cost, in compass_spend.
--
-- Like compass_store_cards, only the scheduled job, with the Compass job key and no
-- session, may record a batch or store memory. Reads are the owner's session or the
-- job inside a read-only transaction; a mentor never sees any of it. Expand only: new
-- tables, new functions, and compass_spend_month replaced to count reservations.

create table portal.compass_memory (
  id           bigint generated always as identity primary key,
  evidence_key text not null unique check (evidence_key ~ '^[a-z0-9-]{1,60}:[a-z-]{1,20}:[a-z]{1,10}$'),
  fact         text not null check (length(trim(fact)) between 1 and 200),
  source       text not null check (length(trim(source)) between 1 and 200),
  -- The first day it is forgotten.
  expires_on   date not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  edited_at    timestamptz
);

create table portal.compass_memory_tombstones (
  evidence_key text primary key check (evidence_key ~ '^[a-z0-9-]{1,60}:[a-z-]{1,20}:[a-z]{1,10}$'),
  deleted_at   timestamptz not null default now()
);

create table portal.compass_watches (
  kind       text primary key check (kind in ('protein-low', 'no-gym', 'recall-ready')),
  threshold  integer not null check (threshold between 1 and 200),
  created_at timestamptz not null default now()
);

create table portal.compass_batches (
  id            bigint generated always as identity primary key,
  batch_id      text not null unique check (batch_id ~ '^msgbatch_[A-Za-z0-9_-]{1,100}$'),
  -- The owner's day it was sent, and the month its cost counts in.
  day           date not null,
  month         date not null check (extract(day from month) = 1),
  model         text not null check (model ~ '^claude-[a-z0-9-]{1,60}$'),
  reserved_usd  numeric(12, 6) not null check (reserved_usd >= 0 and reserved_usd < 10),
  -- The last answer it reflects on, so the next batch starts after it.
  feedback_upto bigint not null,
  -- What the code gave an idea request (facts), so its answer is checked against the same.
  view          jsonb not null default '{}' check (jsonb_typeof(view) = 'object' and pg_column_size(view) < 32768),
  submitted_at  timestamptz not null default now(),
  collected_at  timestamptz,
  status        text not null default 'submitted' check (status in ('submitted', 'collected', 'failed'))
);
create index compass_batches_open on portal.compass_batches (id) where collected_at is null;

alter table portal.compass_memory enable row level security;
alter table portal.compass_memory_tombstones enable row level security;
alter table portal.compass_watches enable row level security;
alter table portal.compass_batches enable row level security;
revoke all on table portal.compass_memory from public, anon, authenticated;
revoke all on table portal.compass_memory_tombstones from public, anon, authenticated;
revoke all on table portal.compass_watches from public, anon, authenticated;
revoke all on table portal.compass_batches from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reads: the owner's session, or the job read-only
-- ---------------------------------------------------------------------------

-- The facts still remembered on p_today, newest first, and the watches set.
create function public.compass_memory_read(p_today date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(coalesce(auth.uid(), portal.compass_job_account())), false) then
    raise exception 'Only the owner can read Compass''s memory.' using errcode = '42501';
  end if;
  if p_today is null then
    raise exception 'Give the day.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'facts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'evidence_key', m.evidence_key, 'fact', m.fact, 'source', m.source,
               'expires_on', m.expires_on, 'edited', m.edited_at is not null, 'updated_at', m.updated_at)
             order by m.updated_at desc, m.id desc)
      from portal.compass_memory m
      where m.expires_on > p_today
    ), '[]'::jsonb),
    'watches', coalesce((
      select jsonb_agg(jsonb_build_object('kind', w.kind, 'threshold', w.threshold) order by w.kind)
      from portal.compass_watches w
    ), '[]'::jsonb));
end;
$function$;

-- What the nightly reflection needs: the answers to cards in the 28 days before p_today
-- (each with the card's signal and when it was made, never its text), the last answer
-- already reflected on, the keys of facts remembered and deleted, and the batches not
-- yet collected.
create function public.compass_reflect_read(p_today date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(coalesce(auth.uid(), portal.compass_job_account())), false) then
    raise exception 'Only the owner can read Compass''s memory.' using errcode = '42501';
  end if;
  if p_today is null then
    raise exception 'Give the day.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'feedback', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', f.id, 'signal_id', c.signal_id, 'outcome', f.outcome, 'reason', f.reason, 'at', f.at)
             order by f.id)
      from (select * from portal.compass_feedback
            where at >= (p_today - 28)::timestamptz order by id desc limit 200) f
      join portal.compass_cards c on c.id = f.card_id
    ), '[]'::jsonb),
    'upto', (select max(b.feedback_upto) from portal.compass_batches b),
    'remembered', coalesce((
      select jsonb_agg(jsonb_build_object('evidence_key', m.evidence_key, 'edited', m.edited_at is not null)
             order by m.id)
      from portal.compass_memory m where m.expires_on > p_today
    ), '[]'::jsonb),
    'tombstones', coalesce((
      select jsonb_agg(t.evidence_key order by t.evidence_key) from portal.compass_memory_tombstones t
    ), '[]'::jsonb),
    'batches', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'batch_id', b.batch_id, 'day', b.day, 'month', b.month, 'model', b.model,
               'reserved_usd', b.reserved_usd, 'view', b.view)
             order by b.id)
      from portal.compass_batches b where b.collected_at is null
    ), '[]'::jsonb));
end;
$function$;

-- The month's spend so far, in US dollars, with what batches still out may cost. The
-- Compass job (read-only) or the owner's session; never the connector or a member.
create or replace function public.compass_spend_month(p_month date)
returns numeric
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(coalesce(auth.uid(), portal.compass_job_account())), false) then
    raise exception 'Only the owner can read Compass''s spend.' using errcode = '42501';
  end if;
  if p_month is null then
    raise exception 'Give the month.' using errcode = '22023';
  end if;
  return (select coalesce(sum(s.cost_usd), 0) from portal.compass_spend s where s.month = p_month)
       + (select coalesce(sum(b.reserved_usd), 0) from portal.compass_batches b
          where b.month = p_month and b.collected_at is null);
end;
$function$;

-- ---------------------------------------------------------------------------
-- The nightly job: the Compass job key, no session
-- ---------------------------------------------------------------------------

-- Records a batch just sent. Returns its row's id.
create function public.compass_batch_submitted(
  p_batch_id text,
  p_day date,
  p_month date,
  p_model text,
  p_reserved_usd numeric,
  p_feedback_upto bigint,
  p_view jsonb default '{}'
)
returns bigint
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_id bigint;
begin
  if auth.uid() is not null or not portal.compass_job_key() then
    raise exception 'Only the scheduled Compass job can record a batch.' using errcode = '42501';
  end if;
  if p_day is null or p_feedback_upto is null then
    raise exception 'Give the day and the last answer.' using errcode = '22023';
  end if;
  insert into portal.compass_batches (batch_id, day, month, model, reserved_usd, feedback_upto, view)
  values (p_batch_id, p_day, p_month, p_model, p_reserved_usd, p_feedback_upto, coalesce(p_view, '{}'::jsonb))
  returning id into v_id;
  -- Thirty days of batches are plenty to look back on.
  delete from portal.compass_batches where collected_at < now() - interval '30 days';
  update portal.job_keys set last_used_at = now() where scope = 'compass';
  return v_id;
end;
$function$;

-- Closes a batch: stores its memory updates (at most 5), records what it really cost in
-- compass_spend in place of its reservation, and marks it collected, or failed when
-- p_facts is null (it expired or errored). A fact under a tombstoned key is skipped; a
-- fact already remembered gets the new source and the later expiry, and the new words
-- only when the owner has not edited it. Forgets facts past their day. Returns how many
-- facts were stored or renewed; null when the batch was already closed.
create function public.compass_batch_collected(
  p_batch bigint,
  p_today date,
  p_facts jsonb,
  p_spend jsonb
)
returns integer
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_batch portal.compass_batches;
  v_count integer := 0;
  v_fact jsonb;
  v_key text;
begin
  if auth.uid() is not null or not portal.compass_job_key() then
    raise exception 'Only the scheduled Compass job can store memory.' using errcode = '42501';
  end if;
  if p_today is null then
    raise exception 'Give the day.' using errcode = '22023';
  end if;
  if p_facts is not null and (jsonb_typeof(p_facts) <> 'array' or jsonb_array_length(p_facts) > 5) then
    raise exception 'Give at most 5 facts.' using errcode = '22023';
  end if;
  if p_spend is null or jsonb_typeof(p_spend) <> 'array' or jsonb_array_length(p_spend) > 5 then
    raise exception 'Give the batch''s spend, one row a request.' using errcode = '22023';
  end if;
  select * into v_batch from portal.compass_batches b where b.id = p_batch for update;
  if not found then
    raise exception 'That batch is not recorded.' using errcode = 'P0002';
  end if;
  if v_batch.collected_at is not null then
    return null;
  end if;

  insert into portal.compass_spend
    (month, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_usd, outcome)
  select v_batch.month, v_batch.model, (s->>'input_tokens')::integer, (s->>'output_tokens')::integer,
         (s->>'cache_write_tokens')::integer, (s->>'cache_read_tokens')::integer, (s->>'cost_usd')::numeric,
         s->>'outcome'
  from jsonb_array_elements(p_spend) s;

  for v_fact in select * from jsonb_array_elements(coalesce(p_facts, '[]'::jsonb)) loop
    v_key := v_fact->>'evidence_key';
    continue when exists (select 1 from portal.compass_memory_tombstones t where t.evidence_key = v_key);
    if (v_fact->>'expires_on')::date <= p_today then
      raise exception 'A fact must be kept past today.' using errcode = '22023';
    end if;
    insert into portal.compass_memory (evidence_key, fact, source, expires_on)
    values (v_key, v_fact->>'fact', v_fact->>'source', (v_fact->>'expires_on')::date)
    on conflict (evidence_key) do update
      set fact = case when portal.compass_memory.edited_at is null then excluded.fact
                      else portal.compass_memory.fact end,
          source = excluded.source,
          expires_on = greatest(portal.compass_memory.expires_on, excluded.expires_on),
          updated_at = now();
    v_count := v_count + 1;
  end loop;

  update portal.compass_batches
     set collected_at = now(), status = case when p_facts is null then 'failed' else 'collected' end
   where id = p_batch;
  delete from portal.compass_memory where expires_on <= p_today;
  update portal.job_keys set last_used_at = now() where scope = 'compass';
  return v_count;
end;
$function$;

-- ---------------------------------------------------------------------------
-- The owner's session
-- ---------------------------------------------------------------------------

-- Changes a fact's words. Returns false when the fact is gone.
create function public.compass_memory_edit(p_id bigint, p_fact text)
returns boolean
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(auth.uid()), false) then
    raise exception 'Only the owner can change Compass''s memory.' using errcode = '42501';
  end if;
  if p_fact is null or length(trim(p_fact)) not between 1 and 200 then
    raise exception 'Keep a fact to 200 characters.' using errcode = '22023';
  end if;
  update portal.compass_memory set fact = trim(p_fact), edited_at = now(), updated_at = now() where id = p_id;
  return found;
end;
$function$;

-- Forgets a fact for good: its key is kept, so the same evidence never brings it back.
-- Returns false when the fact is already gone.
create function public.compass_memory_delete(p_id bigint)
returns boolean
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_key text;
begin
  if not coalesce(portal.is_owner(auth.uid()), false) then
    raise exception 'Only the owner can change Compass''s memory.' using errcode = '42501';
  end if;
  delete from portal.compass_memory where id = p_id returning evidence_key into v_key;
  if v_key is null then
    return false;
  end if;
  insert into portal.compass_memory_tombstones (evidence_key) values (v_key) on conflict do nothing;
  return true;
end;
$function$;

-- Sets a watch from the list, with its number, or changes its number.
create function public.compass_watch_set(p_kind text, p_threshold integer)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(auth.uid()), false) then
    raise exception 'Only the owner can set a watch.' using errcode = '42501';
  end if;
  insert into portal.compass_watches (kind, threshold) values (p_kind, p_threshold)
  on conflict (kind) do update set threshold = excluded.threshold;
end;
$function$;

-- Stops a watch. Returns false when it was not set.
create function public.compass_watch_remove(p_kind text)
returns boolean
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  if not coalesce(portal.is_owner(auth.uid()), false) then
    raise exception 'Only the owner can stop a watch.' using errcode = '42501';
  end if;
  delete from portal.compass_watches where kind = p_kind;
  return found;
end;
$function$;

revoke all on function public.compass_memory_read(date) from public;
revoke all on function public.compass_reflect_read(date) from public;
revoke all on function public.compass_batch_submitted(text, date, date, text, numeric, bigint, jsonb) from public;
revoke all on function public.compass_batch_collected(bigint, date, jsonb, jsonb) from public;
revoke all on function public.compass_memory_edit(bigint, text) from public, anon;
revoke all on function public.compass_memory_delete(bigint) from public, anon;
revoke all on function public.compass_watch_set(text, integer) from public, anon;
revoke all on function public.compass_watch_remove(text) from public, anon;
-- The scheduled job calls with the anon key and the job key's header.
grant execute on function public.compass_memory_read(date) to anon, authenticated;
grant execute on function public.compass_reflect_read(date) to anon, authenticated;
grant execute on function public.compass_batch_submitted(text, date, date, text, numeric, bigint, jsonb) to anon;
grant execute on function public.compass_batch_collected(bigint, date, jsonb, jsonb) to anon;
grant execute on function public.compass_memory_edit(bigint, text) to authenticated;
grant execute on function public.compass_memory_delete(bigint) to authenticated;
grant execute on function public.compass_watch_set(text, integer) to authenticated;
grant execute on function public.compass_watch_remove(text) to authenticated;
