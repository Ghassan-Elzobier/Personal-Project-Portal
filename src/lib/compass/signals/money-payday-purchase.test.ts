import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetView, type BudgetData, type Planned } from "../../money/budget.ts";
import { snapshot } from "../test-snapshot.ts";
import { moneyPaydayPurchase } from "./money-payday-purchase.ts";

// Made-up money: payday the last working day of the month (Mon 30 Nov 2026), £160 a week.
const PAYDAY = "2026-11-30";
const lamp: Planned = { id: 7, name: "Example lamp", pence: 6_000, dueOn: "2026-12-05", funding: "safe", weeks: 1 };
const plan = (o: Partial<BudgetData> = {}): BudgetData => ({
  balancePence: 250_000,
  allowancePence: 16_000,
  bufferPence: 0,
  bufferFrom: null,
  paydayRule: "last-working-day",
  firstPayday: null,
  categories: [],
  unsortedWeek: 0,
  unsortedLastWeek: 0,
  planned: [lamp],
  ...o,
});
const run = (d: BudgetData, today: string) =>
  moneyPaydayPurchase.propose(
    snapshot({ today, money: { data: d, view: budgetView(d, today), forecast: null, alerts: [] } }),
  );

test("the day after payday, a planned purchase that fits is offered a look, with Money's own numbers", () => {
  const card = run(plan(), "2026-12-01");
  assert.equal(card?.text, "Payday's in, and Example lamp at £60.00 fits your plan now. Have a look at it in Money?");
  assert.match(
    card!.why,
    /^You planned it for 5 Dec\. It fits without changing your weekly amount\. From this week's amount: £100\.00 left this week after\.$/,
  );
  assert.deepEqual(card?.actionArgs, { href: "/life/money#planned-title" });
  assert.equal(card?.subject, `7:${PAYDAY}`);
  assert.equal(card?.expiresAt, "2026-12-03");
});

test("on payday itself and two days after, it speaks; the third day it is quiet", () => {
  assert.ok(run(plan(), PAYDAY));
  assert.ok(run(plan(), "2026-12-02"));
  assert.equal(run(plan(), "2026-12-03"), null);
  assert.equal(run(plan(), "2026-11-27"), null, "the Friday before payday");
});

test("a purchase that doesn't fit, one already due, or none planned stays quiet", () => {
  assert.equal(run(plan({ balancePence: 5_000 }), "2026-12-01"), null, "out of reach");
  assert.equal(run(plan({ planned: [{ ...lamp, dueOn: "2026-11-29" }] }), "2026-12-01"), null);
  assert.equal(run(plan({ planned: [] }), "2026-12-01"), null);
  assert.equal(moneyPaydayPurchase.propose(snapshot({ today: "2026-12-01" })), null);
});

test("the payee-like name is shortened and stripped of links", () => {
  const odd = { ...lamp, name: "Lamp https://example.test/buy now!" };
  assert.match(run(plan({ planned: [odd] }), "2026-12-01")!.text, /^Payday's in, and Lamp now at £60\.00/);
});
