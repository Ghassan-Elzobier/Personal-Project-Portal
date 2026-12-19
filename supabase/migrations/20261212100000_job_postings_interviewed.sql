-- Whether each role ever reached interview, so Applications can show what came of the
-- applications sent (#398). The board read gains one field, `interviewed`: true when
-- the role's history holds an interview or offer stage, even if it ended later. Every
-- other field is unchanged, so the old code and the new both read it (expand only).
-- The EXISTS uses job_events_posting_idx.

create or replace function public.tracker_job_postings()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  perform portal.require_task_owner(null);
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'gid', p.gid::text, 'source_kind', s.kind, 'source_name', s.name, 'title', p.title, 'company', p.company,
        'location', p.location, 'location_tier', p.location_tier, 'url', p.url, 'posted_on', p.posted_on, 'salary', p.salary,
        'family', p.family, 'seniority', p.seniority, 'has_body', p.body <> '', 'requirements', p.requirements, 'details', p.details,
        'first_seen_at', p.first_seen_at, 'last_seen_at', p.last_seen_at, 'closed_at', p.closed_at,
        'interest', t.interest, 'stage', coalesce(t.stage, 'new'), 'next_action', coalesce(t.next_action, ''), 'next_action_on', t.next_action_on,
        'notes', coalesce(t.notes, ''), 'legacy_rating', t.legacy_rating, 'applied_on', t.applied_on,
        'interviewed', exists (select 1 from portal.job_events e where e.posting_gid = p.gid and e.stage in ('interview', 'offer'))
      )
      order by p.first_seen_at desc, p.gid desc
    )
    from portal.job_postings p
    join portal.job_sources s on s.gid = p.source_gid
    left join portal.job_tracking t on t.posting_gid = p.gid
    where p.closed_at is null or p.closed_at > now() - interval '30 days' or coalesce(t.stage, 'new') not in ('new', 'passed') or t.legacy_rating is not null
  ), '[]'::jsonb);
end;
$function$;
