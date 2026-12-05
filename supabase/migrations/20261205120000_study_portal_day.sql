-- Two study writes worked out their dates from the database's own date (current_date,
-- UTC on Supabase), while every other study date comes from the portal's clock in the
-- owner's time zone (src/lib/dates/clock.ts): tracker_rate_review takes its due date
-- from the page. So between midnight and 1 am in summer, a stuck exercise's review or
-- a tutor session's recall card landed a day early, and the test suite's pinned day
-- never reached them. These versions take the day from the caller, as money_read did
-- in 20261202140000_money_read_month.sql, and are otherwise the same.
--
-- Expand, then contract: the old versions stay for the code still deployed while this
-- ships, and a later pull request removes them once nothing calls them. p_today sits
-- before p_access_hash with no default, so a call without it (by position or by name)
-- still reaches only the old version, and a call with it only the new one.

-- p_status null clears the exercise. A stuck or hinted one comes back for review,
-- one or two days after the caller's day.
create function public.tracker_set_exercise(p_task bigint, p_number integer, p_status text, p_today date, p_access_hash text default null)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_count integer;
  v_prompt text;
  v_due date;
begin
  perform portal.require_task_owner(p_access_hash);
  select t.exercise_count into v_count from portal.tasks t where t.gid = p_task;
  if not found then
    raise exception 'That task no longer exists.' using errcode = 'P0002';
  end if;
  if p_number < 1 or (v_count is not null and p_number > v_count) then
    raise exception 'That exercise is not in this set.' using errcode = '22023';
  end if;

  if p_status is null then
    delete from portal.task_exercises e where e.task_gid = p_task and e.number = p_number;
    return;
  end if;

  insert into portal.task_exercises (task_gid, number, status)
  values (p_task, p_number, p_status)
  on conflict (task_gid, number) do update set status = excluded.status, updated_at = now();

  perform portal.mark_started(p_task);

  if p_status in ('stuck', 'hint') then
    v_prompt := 'Redo exercise ' || p_number || ' from a blank page.';
    v_due := coalesce(p_today, current_date) + case when p_status = 'stuck' then 1 else 2 end;
    insert into portal.reviews (task_gid, kind, prompt, due_on)
    values (p_task, 'exercise', v_prompt, v_due)
    on conflict (task_gid, prompt) do update
      set retired_at = null, step = 0, due_on = least(excluded.due_on, portal.reviews.due_on);
  end if;
end;
$function$;

-- As before ([{prompt, days, answer}]), and each card is due its days after the caller's day.
create function public.tutor_end_session(p_session bigint, p_status text, p_summary text, p_reviews jsonb, p_today date, p_access_hash text default null)
returns integer
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_session portal.tutor_sessions;
  v_review jsonb;
  v_added integer := 0;
begin
  perform portal.require_tutor_owner(p_access_hash);
  v_session := portal.tutor_open_session(p_session);
  update portal.tutor_sessions
     set status = p_status, summary = coalesce(p_summary, ''), updated_at = now()
   where gid = p_session;

  if v_session.task_gid is not null and p_status = 'done' then
    for v_review in select * from jsonb_array_elements(coalesce(p_reviews, '[]'::jsonb)) loop
      insert into portal.reviews (task_gid, kind, prompt, due_on, answer)
      values (v_session.task_gid, 'idea', v_review ->> 'prompt', coalesce(p_today, current_date) + (v_review ->> 'days')::integer,
              nullif(trim(v_review ->> 'answer'), ''))
      on conflict (task_gid, prompt) do update
        set retired_at = null, step = 0, due_on = least(excluded.due_on, coalesce(portal.reviews.due_on, excluded.due_on)),
            -- A card that comes back keeps the answer it had, unless this session gives a new one.
            answer = coalesce(excluded.answer, portal.reviews.answer);
      v_added := v_added + 1;
    end loop;
  end if;
  return v_added;
end;
$function$;

do $grants$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.tracker_set_exercise(bigint, integer, text, date, text)',
    'public.tutor_end_session(bigint, text, text, jsonb, date, text)'
  ] loop
    execute format('revoke all on function %s from public', v_fn);
    execute format('grant execute on function %s to anon, authenticated, service_role', v_fn);
  end loop;
end;
$grants$;
