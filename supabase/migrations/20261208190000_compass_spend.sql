-- Compass: what the composer spends on the Claude API, kept so a month never passes $20.
--
-- Each scheduled run that asks Claude (src/lib/compass/compose.ts) records the call's
-- tokens and cost here, whether its answer was used, dropped by the checks, or never
-- came; and reads the month's total before the next call (src/lib/compass/spend.ts:
-- Sonnet below $16, Haiku from $16, nothing from $20 until the 1st). The month is the
-- owner's, worked out in their time zone by the code and passed as its first day.
--
-- Like compass_store_cards (20261208173000_compass_runs.sql), only the scheduled run,
-- with the Compass job key and no session, may record. The month's total may be read
-- by the job (read-only, as it reads everything) or the owner's session; never a
-- member or the connector. Nothing here touches the owner's data. Expand only.

create table portal.compass_spend (
  id                 bigint generated always as identity primary key,
  month              date not null check (extract(day from month) = 1),
  at                 timestamptz not null default now(),
  model              text not null check (model ~ '^claude-[a-z0-9-]{1,60}$'),
  input_tokens       integer not null check (input_tokens >= 0),
  output_tokens      integer not null check (output_tokens >= 0),
  cache_write_tokens integer not null check (cache_write_tokens >= 0),
  cache_read_tokens  integer not null check (cache_read_tokens >= 0),
  cost_usd           numeric(12, 6) not null check (cost_usd >= 0 and cost_usd < 100),
  outcome            text not null check (outcome in ('used', 'dropped', 'failed'))
);
create index compass_spend_month on portal.compass_spend (month);
alter table portal.compass_spend enable row level security;
revoke all on table portal.compass_spend from public, anon, authenticated;

-- Records one composer call in its month and returns the month's new total. Only the
-- scheduled run, with the Compass job key, may call it.
create function public.compass_record_spend(
  p_month date,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cache_write_tokens integer,
  p_cache_read_tokens integer,
  p_cost_usd numeric,
  p_outcome text
)
returns numeric
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  -- The run has no session: a member's or the owner's session sending the key is still that person.
  if auth.uid() is not null or not portal.compass_job_key() then
    raise exception 'Only the scheduled Compass run can record its spend.' using errcode = '42501';
  end if;
  if p_month is null or extract(day from p_month) <> 1 then
    raise exception 'Give the first day of the month.' using errcode = '22023';
  end if;

  insert into portal.compass_spend
    (month, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_usd, outcome)
  values
    (p_month, p_model, p_input_tokens, p_output_tokens, p_cache_write_tokens, p_cache_read_tokens, p_cost_usd, p_outcome);
  -- A year of calls is plenty to look back on.
  delete from portal.compass_spend where month < p_month - interval '12 months';
  return (select coalesce(sum(s.cost_usd), 0) from portal.compass_spend s where s.month = p_month);
end;
$function$;

-- The month's spend so far, in US dollars. The Compass job (read-only) or the owner's
-- session; never the connector or a member.
create function public.compass_spend_month(p_month date)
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
  return (select coalesce(sum(s.cost_usd), 0) from portal.compass_spend s where s.month = p_month);
end;
$function$;

revoke all on function public.compass_record_spend(date, text, integer, integer, integer, integer, numeric, text) from public;
revoke all on function public.compass_spend_month(date) from public;
-- The scheduled run calls with the anon key and the job key's header.
grant execute on function public.compass_record_spend(date, text, integer, integer, integer, integer, numeric, text) to anon;
grant execute on function public.compass_spend_month(date) to anon, authenticated;
