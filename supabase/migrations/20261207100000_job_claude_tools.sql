-- Jobs: two narrow tools for Claude (issue #184).
--
-- The job RPCs take no connector token on purpose (20261105140000_job_tracker.sql):
-- adverts are untrusted text, so the connector never reaches them. The owner chose
-- to let Claude see where each application stands and give it a dated next step,
-- so these two functions open exactly that and nothing more:
--
--   claude_job_applications reads the roles the owner is tracking (saved and
--   beyond): the id, the title and employer cut to 120 characters, the stage, the
--   next action and its day, the day applied, whether the advert has closed and the
--   closing day the rules read. Never the advert, its requirements, the link, notes
--   or anything about the feeds.
--
--   claude_set_job_step changes a role's next action, its day and, if given, its
--   stage: the same fields the role pane saves, with the same checks. A new stage is
--   recorded as an event, as the pane's is, and Applied stamps the day applied.
--
-- The tracker_ RPCs stay as they were: session only, still pinned by 07_job_tracker.
-- Both functions check for the owner themselves, from a session or a live token.
-- New functions beside the old ones: the deployment still serving never calls them.

create function public.claude_job_applications(p_access_hash text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  perform portal.require_task_owner(p_access_hash);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'gid', p.gid::text,
             'title', left(p.title, 120),
             'company', left(p.company, 120),
             'stage', t.stage,
             'next_action', t.next_action,
             'next_action_on', t.next_action_on,
             'applied_on', t.applied_on,
             'closed_at', p.closed_at,
             'closes_on', case when (p.details ->> 'closesOn') ~ '^\d{4}-\d{2}-\d{2}$' then p.details ->> 'closesOn' end
           ) order by t.next_action_on nulls first, p.gid)
    from portal.job_tracking t
    join portal.job_postings p on p.gid = t.posting_gid
    where t.stage in ('saved', 'applied', 'interview', 'offer')
  ), '[]'::jsonb);
end;
$function$;

create function public.claude_set_job_step(
  p_posting bigint,
  p_next_action text,
  p_next_action_on date,
  p_stage text default null,
  p_access_hash text default null,
  p_today date default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_action text := trim(coalesce(p_next_action, ''));
  v_title text;
  v_before text;
  v_after text;
begin
  perform portal.require_task_owner(p_access_hash);
  select left(p.title, 120) into v_title from portal.job_postings p where p.gid = p_posting;
  if not found then
    raise exception 'That role is not there.' using errcode = 'P0002';
  end if;
  if length(v_action) > 300 then
    raise exception 'Keep the next action under 300 characters.' using errcode = '22023';
  end if;
  if p_stage is not null and p_stage not in ('new', 'saved', 'applied', 'interview', 'offer', 'rejected', 'passed') then
    raise exception 'That is not a stage.' using errcode = '22023';
  end if;

  insert into portal.job_tracking (posting_gid) values (p_posting) on conflict (posting_gid) do nothing;
  select t.stage into v_before from portal.job_tracking t where t.posting_gid = p_posting for update;

  update portal.job_tracking t
     set next_action = v_action,
         next_action_on = p_next_action_on,
         stage = coalesce(p_stage, t.stage),
         updated_at = now()
   where t.posting_gid = p_posting
  returning t.stage into v_after;

  if v_after is distinct from v_before then
    insert into portal.job_events (posting_gid, stage) values (p_posting, v_after);
    if v_after = 'applied' then
      update portal.job_tracking
         set applied_on = coalesce(applied_on, coalesce(p_today, current_date))
       where posting_gid = p_posting;
    end if;
  end if;

  return jsonb_build_object(
    'gid', p_posting::text,
    'title', v_title,
    'stage_before', v_before,
    'stage', v_after,
    'next_action', v_action,
    'next_action_on', p_next_action_on
  );
end;
$function$;

-- anon too: connector calls have no session and prove themselves with p_access_hash.
do $$
declare f text;
begin
  foreach f in array array[
    'claude_job_applications(text)',
    'claude_set_job_step(bigint, text, date, text, text, date)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role', f);
  end loop;
end;
$$;
