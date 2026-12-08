-- Compass 8 (#359): a scheduled Compass run reads the owner's Google connection, so its
-- schedule has the study sessions and events kept in Google Calendar. Without them a
-- run's week is missing time that is spoken for: the overload signal would undercount a
-- day's study, and a move it offers could land on an event.
--
-- A new read beside public.google_connection(), which stays session-only as it was. This
-- one answers only the Compass job: the job key in the x-compass-job header, inside a
-- read-only transaction (portal.compass_job_account()). A session, another member, a
-- caller with no key or the wrong one, and the Claude connector (whose token it never
-- takes) are refused. Writing and clearing the connection stay session-only.

create function public.compass_google_connection()
returns table (refresh_token text, google_email text, connected_at timestamptz)
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_account uuid := case when auth.uid() is null then portal.compass_job_account() end;
begin
  if v_account is null or not coalesce(portal.is_owner(v_account), false) then
    raise exception 'Only a Compass run can read the Google connection here.' using errcode = '42501';
  end if;

  return query
    select g.refresh_token, g.google_email, g.connected_at
    from portal.google_connections g
    where g.account_id = v_account;
end;
$function$;

revoke all on function public.compass_google_connection() from public, anon, authenticated;
grant execute on function public.compass_google_connection() to anon, service_role;
