import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetView, type BudgetData } from "../../money/budget.ts";
import type { Bill } from "../../money/recurring.ts";
import type { Alert } from "../../money/state.ts";
import { snapshot, TODAY } from "../test-snapshot.ts";
import { moneySubscriptions } from "./money-subscriptions.ts";

// Made-up services and amounts throughout.
const bill = (o: Partial<Bill> = {}): Bill => ({
  id: 1,
  ident: "example-streaming",
  merchantKey: "example-streaming",
  bandPence: null,
  name: "Example Streaming",
  cadence: "monthly",
  anchorOn: "2026-10-25",
  expectedPence: 1_000,
  variable: false,
  category: "subscriptions",
  status: "active",
  addedBy: "engine",
  createdAt: "2026-10-11T05:30:00Z",
  lastPaidOn: "2026-10-25",
  lastPence: 1_000,
  reviewedOn: null,
  verdict: null,
  ...o,
});
const data = (bills: Bill[]): BudgetData => ({
  balancePence: 100_000,
  allowancePence: null,
  bufferPence: 0,
  bufferFrom: null,
  paydayRule: "last-working-day",
  firstPayday: null,
  categories: [],
  unsortedWeek: 0,
  unsortedLastWeek: 0,
  bills,
});
const rise = (id: number, name = "Example Streaming"): Alert => ({
  id,
  kind: "price-rise",
  raisedAt: "",
  payment: null,
  detail: { from_pence: 1_000, to_pence: 1_200, on: "2026-11-10", name },
});
const run = (bills: Bill[], alerts: Alert[] = []) => {
  const d = data(bills);
  return moneySubscriptions.propose(
    snapshot({ money: { data: d, view: budgetView(d, TODAY), forecast: null, alerts } }),
  );
};

test("a price rise Money's first prompt doesn't show is offered a look, with the year's difference", () => {
  // Money's first prompt shows alert 1; this card takes the next one.
  const card = run([bill({ expectedPence: 1_200, reviewedOn: TODAY })], [rise(1, "Example Gym"), rise(2)]);
  assert.equal(
    card?.text,
    "Example Streaming went up from £10.00 to £12.00. Still worth it to you? Have a look in Money?",
  );
  assert.equal(card?.why, "Money noticed the new price on 10 Nov. Over a year that is £24.00 more.");
  assert.deepEqual(card?.actionArgs, { href: "/life/money#subscriptions-title" });
  assert.equal(card?.subject, "alert:2");
});

test("a price rise Money already shows first is left to it", () => {
  assert.equal(run([bill({ reviewedOn: TODAY })], [rise(1)]), null);
});

test("with no rise, the costliest subscription due its keep-or-cancel look is offered", () => {
  const card = run([
    bill(),
    bill({ id: 2, name: "Example News", expectedPence: 800 }),
    bill({ id: 3, name: "Example Music", expectedPence: 2_000, reviewedOn: "2026-10-01" }),
  ]);
  assert.equal(card?.text, "Example Streaming costs about £10.00 a month. Still using it? Have a look in Money?");
  assert.match(card!.why, /every 90 days.*about £2\.31 a week\.$/);
  assert.equal(card?.subject, "bill:1:never");
});

test("an answer 89 days ago keeps it quiet; 90 days brings it back", () => {
  assert.equal(run([bill({ reviewedOn: "2026-08-19" })]), null, "89 days");
  assert.ok(run([bill({ reviewedOn: "2026-08-18" })]), "90 days");
});

test("cancelling, not a subscription, or no Money stays quiet", () => {
  assert.equal(run([bill({ verdict: "cancel" })]), null);
  assert.equal(run([bill({ category: "bills" })]), null);
  assert.equal(moneySubscriptions.propose(snapshot()), null);
});
