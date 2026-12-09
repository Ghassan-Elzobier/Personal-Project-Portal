-- Compass's job key reads only while a run is under way (#377).
--
-- Before this, the Compass job key (20261208173000_compass_runs.sql) read as the owner
-- in any read-only transaction, at any hour, for as long as CRON_SECRET stayed the
-- same, and its reads left no trace. Now every run opens a window first
-- (public.compass_job_open, called by runAsCompassJob in src/lib/supabase/job.ts), and
-- the key reads as the owner only within 5 minutes of a window opening: well above the
-- routes' 60-second limit. Each open is a row, so every use of the key is recorded,
-- and at most 24 open in any 24 hours: the schedule needs 17 (vercel.json).
--
-- Expand, then contract: until the first window opens, the key reads as before, so
-- the deployment still serving when this applies keeps working. The new code's first
-- run closes that path for good: the newest window is never deleted.

create table portal.compass_job_windows (
  id        bigint generated always as identity primary key,
  opened_at timestamptz not null default now()
);
create index compass_job_windows_opened on portal.compass_job_windows (opened_at);
alter table portal.compass_job_windows enable row level security;
revoke all on table portal.compass_job_windows from public, anon, authenticated;

-- The owner's account for a read by the Compass job: only in a read-only transaction,
-- and only while a window opened in the last 5 minutes (or before any window has
-- ever opened). Null otherwise.
create or replace function portal.compass_job_account()
returns uuid
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when current_setting('transaction_read_only') = 'on'
      and portal.compass_job_key()
      and (exists (select 1 from portal.compass_job_windows w where w.opened_at > now() - interval '5 minutes')
           or not exists (select 1 from portal.compass_job_windows))
      then (select m.account_id from portal.members m where m.role = 'owner' order by m.account_id limit 1)
  end;
$function$;

revoke all on function portal.compass_job_account() from public, anon, authenticated;

-- Opens a run's window: the job key may read as the owner for the next 5 minutes.
-- Only the scheduled run, with the Compass job key and no session. False, opening
-- nothing, once 24 have opened in the last 24 hours. Windows older than 30 days are
-- forgotten, never the newest.
create function public.compass_job_open()
returns boolean
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  -- The run has no session: a member's or the owner's session sending the key is still that person.
  if auth.uid() is not null or not portal.compass_job_key() then
    raise exception 'Only the scheduled Compass run can open a run.' using errcode = '42501';
  end if;
  -- One open at a time, so two at once cannot both slip under the cap.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('portal.compass_job_windows'));
  if (select count(*) from portal.compass_job_windows w where w.opened_at > now() - interval '24 hours') >= 24 then
    return false;
  end if;
  insert into portal.compass_job_windows default values;
  delete from portal.compass_job_windows w
  where w.opened_at < now() - interval '30 days'
    and w.id < (select max(x.id) from portal.compass_job_windows x);
  update portal.job_keys set last_used_at = now() where scope = 'compass';
  return true;
end;
$function$;

revoke all on function public.compass_job_open() from public, anon, authenticated;
grant execute on function public.compass_job_open() to anon;
