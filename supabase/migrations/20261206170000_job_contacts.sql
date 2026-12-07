-- Jobs: who the owner knows at an employer.
--
-- A referral makes a hire more likely (Burks et al., QJE 2015), so a role at an
-- employer where the owner knows someone is worth a different first step: ask them
-- before applying. One short note per employer, keyed by the employer's name
-- lowercased and trimmed (as load.ts matches roles), so it shows on every role
-- there, now and later. A contact's name is personal, so the table is the owner's
-- alone: no mentor view reads it, and the RPCs check for the owner first.
--
-- A new table and new RPCs beside the old ones: the deployment still serving never
-- calls them.

create table portal.job_contacts (
  employer   text primary key check (employer = lower(trim(employer)) and length(employer) between 1 and 200),
  note       text not null check (length(trim(note)) between 1 and 200),
  updated_at timestamptz not null default now()
);
alter table portal.job_contacts enable row level security;
revoke all on table portal.job_contacts from public, anon, authenticated;

create function public.tracker_job_contacts()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  perform portal.require_task_owner(null);
  return coalesce((
    select jsonb_agg(jsonb_build_object('employer', c.employer, 'note', c.note) order by c.employer)
    from portal.job_contacts c
  ), '[]'::jsonb);
end;
$function$;

-- Sets the note for an employer; an empty note removes it.
create function public.tracker_set_job_contact(p_company text, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_employer text := lower(trim(coalesce(p_company, '')));
  v_note text := trim(coalesce(p_note, ''));
begin
  perform portal.require_task_owner(null);
  if v_employer = '' then
    raise exception 'Name the employer.' using errcode = '22023';
  end if;
  if v_note = '' then
    delete from portal.job_contacts where employer = v_employer;
  else
    insert into portal.job_contacts (employer, note) values (v_employer, v_note)
    on conflict (employer) do update set note = excluded.note, updated_at = now();
  end if;
end;
$function$;

revoke all on function public.tracker_job_contacts() from public, anon;
revoke all on function public.tracker_set_job_contact(text, text) from public, anon;
grant execute on function public.tracker_job_contacts() to authenticated;
grant execute on function public.tracker_set_job_contact(text, text) to authenticated;
