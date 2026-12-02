-- Suite: Money, "this month" from the portal's clock
--
-- money_read counts the month's money out and the unsorted payments from the first
-- day the app gives it (src/lib/dates/clock.ts), not from the database's own date,
-- so the suite's pinned day and the owner's time zone decide the month. Called with
-- nothing, as the previous deployment calls it, it counts from the database's month.

begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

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

create function pg_temp.row(p_fp text, p_day date, p_pence bigint, p_text text, p_merchant text)
returns jsonb
language sql
as $$
  select jsonb_build_object('fingerprint', encode(sha256(convert_to(p_fp, 'UTF8')), 'hex'), 'booked_on', p_day,
    'made_on', p_day, 'pence', p_pence, 'method', 'card', 'description', p_text, 'merchant_key', p_merchant);
$$;

create temp table fx (k text primary key, v text) on commit drop;
grant select, insert, update on fx to authenticated, anon;
insert into fx values ('owner', pg_temp.make_user('money-month-owner@example.test')::text);
insert into portal.members (account_id, role, display_name) values
  ((select v::uuid from fx where k = 'owner'), 'owner', 'Owner');

select pg_temp.act_as((select v::uuid from fx where k = 'owner'));
select public.money_connect('[{"uid": "acc-1", "name": "Current account", "kind": "current", "last4": "1234"}]'::jsonb);
insert into fx values ('account', (public.money_read()->'accounts'->0->>'id'));
insert into fx values ('run', (public.money_sync_begin('connect')->>'run'));
-- Two months ago, a payment no rule knows; nothing at all in the month after it.
select public.money_ingest_transactions((select v::bigint from fx where k = 'run'), (select v::bigint from fx where k = 'account'),
  jsonb_build_array(pg_temp.row('m1', (date_trunc('month', current_date) - interval '2 months')::date + 3, -700,
                                'EXAMPLE MONTH SHOP', 'example-month-shop')),
  '[]'::jsonb);
select public.money_sync_end((select v::bigint from fx where k = 'run'), 'ok');

insert into fx values ('then', (date_trunc('month', current_date) - interval '2 months')::date::text);
insert into fx values ('after', (date_trunc('month', current_date) - interval '1 month')::date::text);

select is(public.money_read((select v::date from fx where k = 'then'))->>'month', (select v from fx where k = 'then'),
  'Given the app''s month, when the owner reads Money, then the month is the one the app gave');
select is((public.money_read((select v::date from fx where k = 'then'))->>'unsorted')::integer, 1,
  'and that month''s payment no rule knows counts as unsorted');
select is((public.money_read((select v::date from fx where k = 'after'))->>'unsorted')::integer, 0,
  'When the app''s month moves on, then the last month''s payment no longer counts');
select is(public.money_read()->>'month', date_trunc('month', current_date)::date::text,
  'Given no month, as the previous deployment calls it, then the database''s month is used');

reset role;
select ok(has_function_privilege('authenticated', 'public.money_read(date)', 'execute'), 'The owner''s role may call it');
select ok(not has_function_privilege('anon', 'public.money_read(date)', 'execute'), 'and anon may not');

select * from finish();
rollback;
