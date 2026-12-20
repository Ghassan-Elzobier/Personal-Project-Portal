-- Suite: Compass settles the cards whose reason has passed (20261220100000_compass_settle_cards.sql)
--
-- Only the scheduled run, with the Compass job key and no session, settles cards. A
-- settled card leaves the owner's list and the run's open cards, and R&D's counts
-- show it as settled. A card the owner acted on or dismissed is left as it was.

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
  perform set_config('request.headers', '{}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- A script or job: the anon key, no session, and the given x-compass-job header.
create function pg_temp.act_as_anon(p_header text default null)
returns void
language plpgsql
as $$
begin
  perform set_config('request.headers',
    case when p_header is null then '{}' else json_build_object('x-compass-job', p_header)::text end, true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('role', 'anon', true);
end;
$$;

create function pg_temp.card(p_dedupe text)
returns bigint
language sql
as $$
  insert into portal.compass_cards
    (signal_id, kind, space, text, why, confidence, evidence_ids, action_op, action_args, expires_at, dedupe)
  values ('study-missed', 'question', 'work', 'A made-up card text.', 'A made-up why.', 0.7, '{made-up:1}',
          'open', '{"href": "/study"}', current_date + 1, p_dedupe)
  returning id;
$$;

create temp table fx (k text primary key, v uuid) on commit drop;
grant select on fx to authenticated, anon;
insert into fx values
  ('owner', pg_temp.make_user('settle-owner@example.test')),
  ('mentor', pg_temp.make_user('settle-mentor@example.test'));
insert into portal.members (account_id, role, display_name) values
  ((select v from fx where k = 'owner'), 'owner', 'Owner'),
  ((select v from fx where k = 'mentor'), 'mentor', 'Mentor');

-- Given made-up keys: the Compass job key, and R&D's metrics key.
delete from portal.job_keys where scope in ('compass', 'compass-metrics');
insert into portal.job_keys (key_hash, scope, label) values
  (encode(sha256(convert_to('made-up-compass-key', 'UTF8')), 'hex'), 'compass', 'Compass runs'),
  (encode(sha256(convert_to('made-up-metrics-key', 'UTF8')), 'hex'), 'compass-metrics', 'R&D counts');

-- Given three open cards, one acted on and one dismissed.
delete from portal.compass_feedback;
delete from portal.compass_cards;
select pg_temp.card('study-missed:settle-open');
select pg_temp.card('study-missed:settle-other');
select pg_temp.card('study-missed:settle-acted');
select pg_temp.card('study-missed:settle-dismissed');
update portal.compass_cards set acted_at = now() where dedupe = 'study-missed:settle-acted';
update portal.compass_cards set dismissed_at = now() where dedupe = 'study-missed:settle-dismissed';

create temp table other on commit drop as
  select id from portal.compass_cards where dedupe = 'study-missed:settle-other';
grant select on other to authenticated, anon;
create temp table today on commit drop as select current_date as d;
grant select on today to authenticated, anon;

-- Refused callers
select pg_temp.act_as((select v from fx where k = 'owner'));
select throws_ok($$ select public.compass_settle_cards(array['study-missed:settle-open']) $$, '42501', null,
  'Given the owner''s own session, When it settles a card, Then it is refused: only the scheduled run settles');
select pg_temp.act_as((select v from fx where k = 'mentor'));
select set_config('request.headers', '{"x-compass-job": "made-up-compass-key"}', true);
select throws_ok($$ select public.compass_settle_cards(array['study-missed:settle-open']) $$, '42501', null,
  'Given another member sending the key, When they settle a card, Then it is refused');
select pg_temp.act_as_anon('not-the-key');
select throws_ok($$ select public.compass_settle_cards(array['study-missed:settle-open']) $$, '42501', null,
  'Given a wrong key, When a card is settled, Then it is refused');
select pg_temp.act_as_anon(null);
select throws_ok($$ select public.compass_settle_cards(array['study-missed:settle-open']) $$, '42501', null,
  'Given no key, When a card is settled, Then it is refused');
reset role;
select is((select count(*)::int from portal.compass_cards where settled_at is not null), 0,
  'Given every refused call, When the cards are looked at, Then none is settled');

-- The scheduled run
select pg_temp.act_as_anon('made-up-compass-key');
select is(
  public.compass_settle_cards(array['study-missed:settle-open', 'study-missed:settle-acted',
                                    'study-missed:settle-dismissed', 'study-missed:not-stored']),
  1,
  'Given an open card, an acted-on one, a dismissed one and an unknown key, When the run settles them, Then only the open card is settled');
select is(public.compass_settle_cards(array['study-missed:settle-open']), 0,
  'Given a settled card, When the run settles it again, Then nothing changes');
reset role;
select is(
  (select array_agg(dedupe order by dedupe) from portal.compass_cards
   where settled_at is null and (acted_at is not null or dismissed_at is not null)),
  array['study-missed:settle-acted', 'study-missed:settle-dismissed'],
  'Given the owner''s answered cards, When the run asked to settle them, Then they are left as they were');

-- What the owner and the run now see
select pg_temp.act_as((select v from fx where k = 'owner'));
select is(
  (select array_agg((c ->> 'id')::bigint) from jsonb_array_elements(public.compass_open_cards((select d from today))) c),
  (select array_agg(id) from other),
  'Given one card settled, When the owner lists the open cards, Then only the other open card is listed');
select is(
  (select array_agg(c ->> 'dedupe' order by c ->> 'dedupe')
   from jsonb_array_elements(public.compass_run_read((select d from today)) -> 'known') c
   where (c ->> 'open')::boolean),
  array['study-missed:settle-other'],
  'Given one card settled, When the run reads its known cards, Then the settled one is no longer open');

-- R&D's counts
select pg_temp.act_as_anon(null);
select is(
  (public.compass_metrics('made-up-metrics-key', (select d from today)) -> 'signals' -> 0 -> 'settled')::int, 1,
  'Given one card settled, When R&D reads the counts, Then its signal counts one settled');
select is(
  (public.compass_metrics('made-up-metrics-key', (select d from today)) -> 'signals' -> 0 -> 'shown')::int, 4,
  'Given one card settled, When R&D reads the counts, Then it is still counted as shown');

select * from finish();
rollback;
