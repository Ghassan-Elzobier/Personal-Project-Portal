-- Money: a sorted bill still covers the category its payments land in
--
-- Sorting a bill into Subscriptions or Learning replaces its category, but its payments
-- keep theirs. The budget leaves out a bills category's monthly figure only when a bill
-- covers it, so the old category was counted on top of the bill.
--
-- money_bill_json now also sends `covers`: the bills category the bill's latest payment
-- landed in, when that is a bills category other than its own (else an empty list).
--
-- Expand only: one function redefined with one more key; nothing else changes.

-- As 20261123184032_money_history_indexes.sql left it, with `covers` added.
create or replace function portal.money_bill_json(b portal.money_bills, p_named boolean)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'id', b.id, 'ident', case when p_named then b.ident end, 'merchant_key', case when p_named then b.merchant_key end,
    'band_pence', b.band_pence, 'name', case when p_named then b.name end, 'cadence', b.cadence,
    'anchor_on', b.anchor_on, 'expected_pence', b.expected_pence, 'variable', b.variable,
    'category', (select key from portal.money_categories where id = b.category_id),
    'covers', coalesce((select jsonb_agg(c.key) from portal.money_categories c
                        where c.id = l.category_id and c.kind = 'bills'
                          and c.id is distinct from b.category_id), '[]'::jsonb),
    'status', b.status, 'added_by', b.added_by, 'created_at', b.created_at,
    'last_paid_on', l.made_on, 'last_pence', -l.pence,
    'reviewed_on', case when p_named then b.reviewed_on end, 'verdict', case when p_named then b.verdict end)
  from (select null) x
  left join lateral (select t.made_on, t.pence, t.category_id from portal.bank_transactions t
                     where t.merchant_key = b.merchant_key and t.pence < 0
                       and portal.money_bill_matches(b, t)
                     order by t.made_on desc, t.id desc limit 1) l on true;
$function$;
revoke all on function portal.money_bill_json(portal.money_bills, boolean) from public, anon, authenticated;
