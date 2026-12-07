-- Suite: who the owner knows at an employer (20261206170000_job_contacts.sql)
--
-- One short note per employer, matched by the employer's name in any case or
-- spacing. A contact's name is personal: only the owner reads or writes it, and a
-- mentor with the job hunt shared never sees it, in the table or in their view.

begin;
create extension if not exists pgtap with schema extensions;

select plan(12);

create function pg_temp.make_user(p_email text)
returns uuid
language sql
as $$
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, now(), now())
  returning id;
$$;

create function pg_temp.act_as(p_user uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create temp table fx (k text primary key, v uuid) on commit drop;
grant select on fx to authenticated;
insert into fx values
  ('owner', pg_temp.make_user('contact-owner@test.local')),
  ('mentor', pg_temp.make_user('contact-mentor@test.local')),
  ('outsider', pg_temp.make_user('contact-outsider@test.local'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner'),
  ((select v from fx where k = 'mentor'), 'mentor', 'Mentor');

-- The owner
select pg_temp.act_as((select v from fx where k = 'owner'));
select public.tracker_add_job_by_hand(
  '{"title": "Rendering Engineer", "company": "Example Ltd", "location": "London", "location_tier": "london", "family": "graphics", "body": "Requirements"}'::jsonb,
  '{"stage": "saved"}'::jsonb
);
select lives_ok(
  $$ select public.tracker_set_job_contact('  Example Ltd ', 'SECRET CONTACT from uni') $$,
  'Given the owner, When a contact is noted for an employer, Then it is saved');
select is(
  public.tracker_job_contacts(),
  '[{"employer": "example ltd", "note": "SECRET CONTACT from uni"}]'::jsonb,
  'Given a noted contact, When the owner reads contacts, Then the employer is lowercased and trimmed');
select lives_ok(
  $$ select public.tracker_set_job_contact('EXAMPLE LTD', 'SECRET CONTACT, old team') $$,
  'Given the same employer written another way, When a note is saved, Then it replaces the first');
select is(
  public.tracker_job_contacts() -> 0 ->> 'note',
  'SECRET CONTACT, old team',
  'Given a replaced note, When contacts are read, Then the one note is the new one');
select throws_ok(
  $$ select public.tracker_set_job_contact('Example Ltd', repeat('x', 201)) $$,
  '23514', null,
  'Given a note over 200 characters, When it is saved, Then it is refused');
select throws_ok(
  $$ select public.tracker_set_job_contact('  ', 'Someone') $$,
  '22023', null,
  'Given no employer, When a note is saved, Then it is refused');
select public.set_mentor_share((select v from fx where k = 'mentor'), 'job-hunt', true);

-- A mentor with the job hunt shared
select pg_temp.act_as((select v from fx where k = 'mentor'));
select throws_ok(
  $$ select * from portal.job_contacts $$,
  '42501', null,
  'Given a mentor with the job hunt shared, When they select from the contacts table, Then it is refused');
select throws_ok(
  $$ select public.tracker_job_contacts() $$,
  '42501', null,
  'Given a mentor with the job hunt shared, When they read contacts, Then it is refused');
select throws_ok(
  $$ select public.tracker_set_job_contact('Example Ltd', 'Someone') $$,
  '42501', null,
  'Given a mentor, When they set a contact, Then it is refused');
select ok(
  public.tracker_mentor_job_source()::text not like '%SECRET CONTACT%',
  'Given a mentor with the job hunt shared, When they read the job hunt, Then no contact note is in it');

-- Someone with no access
select pg_temp.act_as((select v from fx where k = 'outsider'));
select throws_ok(
  $$ select public.tracker_job_contacts() $$,
  '42501', null,
  'Given someone with no access, When they read contacts, Then it is refused');

-- An empty note clears it
select pg_temp.act_as((select v from fx where k = 'owner'));
select public.tracker_set_job_contact('Example Ltd', '  ');
select is(public.tracker_job_contacts(), '[]'::jsonb, 'Given an empty note, When it is saved, Then the contact is removed');

select * from finish();
rollback;
