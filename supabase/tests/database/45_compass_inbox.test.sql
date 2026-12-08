-- Suite: Compass's inbox of cards and feedback (20261208163000_compass_inbox.sql)
--
-- A card lists until it is acted on, dismissed or expired, and hides while snoozed.
-- Every answer is kept. Only the owner reads cards or answers them: another member,
-- or someone with no access, is refused, in the tables and through the RPCs.

begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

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
  ('owner', pg_temp.make_user('compass-owner@example.test')),
  ('mentor', pg_temp.make_user('compass-mentor@example.test')),
  ('outsider', pg_temp.make_user('compass-outsider@example.test'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner'),
  ((select v from fx where k = 'mentor'), 'mentor', 'Mentor');

-- Given four made-up cards, raised by code (no RPC raises cards yet), on 2026-12-08.
create temp table card (k text primary key, id bigint) on commit drop;
grant select on card to authenticated;
with raised as (
  insert into portal.compass_cards
    (signal_id, kind, space, text, why, confidence, evidence_ids, action_op, action_args, expires_at, dedupe, created_at)
  values
    ('protein-short', 'notify', 'life', 'A little short on protein today.', 'Two meals logged, both light.', 0.80,
     '{meal:1,meal:2}', 'life.add_snack', '{"snack": "yoghurt"}', '2026-12-09', 'protein-short:2026-12-08', '2026-12-08 08:00+00'),
    ('review-due', 'review', 'study', 'Three recall cards are ready.', 'They came due yesterday.', 0.95,
     '{}', null, '{}', '2026-12-11', 'review-due:2026-12-08', '2026-12-08 08:01+00'),
    ('gym-gap', 'question', 'life', 'Fancy a walk instead of the gym?', 'No session this week yet.', 0.50,
     '{}', null, '{}', '2026-12-11', 'gym-gap:2026-w50', '2026-12-08 08:02+00'),
    ('old-signal', 'notify', 'schedule', 'An old card.', 'Raised last week.', 0.60,
     '{}', null, '{}', '2026-12-08', 'old-signal:2026-12-01', '2026-12-01 08:00+00')
  returning id, signal_id
)
insert into card select signal_id, id from raised;

select throws_ok(
  $$ insert into portal.compass_cards (signal_id, kind, space, text, why, confidence, expires_at, dedupe)
     values ('protein-short', 'notify', 'life', 'Again.', 'Again.', 0.8, '2026-12-09', 'protein-short:2026-12-08') $$,
  '23505', null,
  'Given a card with a dedupe key, When the same key is raised again, Then it is refused');
select throws_ok(
  $$ insert into portal.compass_cards (signal_id, kind, space, text, why, confidence, expires_at, dedupe)
     values ('x', 'nag', 'life', 'Hi.', 'Because.', 0.5, '2026-12-09', 'x:1') $$,
  '23514', null,
  'Given a kind other than notify, question or review, When a card is raised, Then it is refused');

-- The owner
select pg_temp.act_as((select v from fx where k = 'owner'));
select is(
  (select jsonb_agg(c ->> 'signal_id') from jsonb_array_elements(public.compass_open_cards('2026-12-08')) c),
  '["protein-short", "review-due", "gym-gap"]'::jsonb,
  'Given four cards, one expiring today, When the owner lists open cards, Then the expired one is not there');
select is(
  public.compass_open_cards('2026-12-08') -> 0,
  jsonb_build_object('id', (select id from card where k = 'protein-short'), 'signal_id', 'protein-short',
    'kind', 'notify', 'space', 'life', 'text', 'A little short on protein today.',
    'why', 'Two meals logged, both light.', 'confidence', 0.80, 'evidence_ids', '["meal:1", "meal:2"]'::jsonb,
    'action_op', 'life.add_snack', 'action_args', '{"snack": "yoghurt"}'::jsonb,
    'created_at', '2026-12-08 08:00+00'::timestamptz, 'expires_at', '2026-12-09'::date),
  'Given a card, When the owner lists it, Then every field the card holds comes back');
select is(
  jsonb_array_length(public.compass_open_cards('2026-12-09')), 2,
  'Given a card that expires on 2026-12-09, When the owner lists open cards that day, Then it no longer lists');

select is(
  public.compass_record_feedback((select id from card where k = 'protein-short'), 'dismissed', 'not_now'),
  true,
  'Given an open card, When the owner dismisses it with a reason, Then it is recorded');
select ok(
  not (public.compass_open_cards('2026-12-08') @> jsonb_build_array(jsonb_build_object('signal_id', 'protein-short'))),
  'Given a dismissed card, When the owner lists open cards, Then it no longer lists');
select is(
  public.compass_record_feedback((select id from card where k = 'protein-short'), 'acted'),
  false,
  'Given a dismissed card, When it is answered again, Then nothing more is recorded');

select is(
  public.compass_snooze((select id from card where k = 'review-due'), '2026-12-10', '2026-12-08'),
  true,
  'Given an open card, When the owner snoozes it until 2026-12-10, Then it is recorded');
select ok(
  not (public.compass_open_cards('2026-12-09') @> jsonb_build_array(jsonb_build_object('signal_id', 'review-due'))),
  'Given a card snoozed until 2026-12-10, When the owner lists open cards on 2026-12-09, Then it is hidden');
select ok(
  public.compass_open_cards('2026-12-10') @> jsonb_build_array(jsonb_build_object('signal_id', 'review-due')),
  'Given a card snoozed until 2026-12-10, When the owner lists open cards that day, Then it is back');
select throws_ok(
  $$ select public.compass_snooze((select id from card where k = 'review-due'), '2026-12-08', '2026-12-08') $$,
  '22023', null,
  'Given a snooze that ends today, When the owner snoozes, Then it is refused');

select is(
  public.compass_record_feedback((select id from card where k = 'gym-gap'), 'acted'),
  true,
  'Given an open card, When the owner acts on it, Then it is recorded');
select is(
  (select jsonb_agg(c ->> 'signal_id') from jsonb_array_elements(public.compass_open_cards('2026-12-10')) c),
  '["review-due"]'::jsonb,
  'Given one card acted on and one dismissed, When the owner lists open cards, Then only the snoozed one is left');
select throws_ok(
  $$ select public.compass_record_feedback((select id from card where k = 'review-due'), 'snoozed') $$,
  '22023', null,
  'Given a snooze sent as plain feedback, When it is recorded, Then it is refused, as a snooze needs a day');
select throws_ok(
  $$ select public.compass_record_feedback(-1, 'acted') $$,
  'P0002', null,
  'Given a card that does not exist, When it is answered, Then it is refused');

-- Another member
select pg_temp.act_as((select v from fx where k = 'mentor'));
select throws_ok(
  $$ select * from portal.compass_cards $$,
  '42501', null,
  'Given another member, When they select from the cards table, Then it is refused');
select throws_ok(
  $$ select public.compass_open_cards('2026-12-10') $$,
  '42501', null,
  'Given another member, When they list open cards, Then it is refused');
select throws_ok(
  $$ select public.compass_record_feedback((select id from card where k = 'review-due'), 'dismissed') $$,
  '42501', null,
  'Given another member, When they dismiss a card, Then it is refused');
select throws_ok(
  $$ select public.compass_snooze((select id from card where k = 'review-due'), '2026-12-20', '2026-12-10') $$,
  '42501', null,
  'Given another member, When they snooze a card, Then it is refused');

-- Someone with no access
select pg_temp.act_as((select v from fx where k = 'outsider'));
select throws_ok(
  $$ select public.compass_open_cards('2026-12-10') $$,
  '42501', null,
  'Given someone with no access, When they list open cards, Then it is refused');

-- Every answer is kept, and nobody else changed a card
reset role;
select results_eq(
  $$ select c.signal_id, f.outcome, f.reason from portal.compass_feedback f
     join portal.compass_cards c on c.id = f.card_id order by f.id $$,
  $$ values ('protein-short'::text, 'dismissed'::text, 'not_now'::text),
            ('review-due', 'snoozed', null), ('gym-gap', 'acted', null) $$,
  'Given the owner''s answers and refused attempts by others, When feedback is read, Then exactly the owner''s three are kept');

select * from finish();
rollback;
