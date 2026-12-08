import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetView, type BudgetData } from "../../money/budget.ts";
import { forecast } from "../../money/forecast.ts";
import type { Bill } from "../../money/recurring.ts";
import type { Alert } from "../../money/state.ts";
import { snapshot } from "../test-snapshot.ts";
import { moneyLook } from "./money-look.ts";

// Made-up money: a monthly rent bill on the 8th.
const rent: Bill = {
  id: 1,
  ident: "example-lettings",
  merchantKey: "example-lettings",
  bandPence: null,
  name: "Rent",
  cadence: "monthly",
  anchorOn: "2026-11-08",
  expectedPence: 50_000,
  variable: false,
  category: "rent",
  status: "active",
  addedBy: "engine",
  createdAt: "",
  lastPaidOn: "2026-11-08",
  lastPence: 50_000,
};
const data = (o: Partial<BudgetData> = {}): BudgetData => ({
  balancePence: 100_000,
  allowancePence: null,
  bufferPence: 0,
  bufferFrom: null,
  paydayRule: "last-working-day",
  firstPayday: null,
  categories: [],
  unsortedWeek: 0,
  unsortedLastWeek: 0,
  bills: [rent],
  ...o,
});
const run = (d: BudgetData, today: string, alerts: Alert[] = []) =>
  moneyLook.propose(
    snapshot({ today, money: { data: d, view: budgetView(d, today), forecast: forecast(d, today), alerts } }),
  );

test("Money's first prompt becomes a card offering a look, with Money's own numbers as the why", () => {
  const card = run(data(), "2026-12-07");
  assert.equal(card?.text, "A bill goes out soon. Have a look in Money?");
  assert.equal(card?.why, "Rent: £500.00 goes out tomorrow. Your balance covers it.");
  assert.deepEqual(card?.actionArgs, { href: "/life/money#bills-title" });
  assert.equal(card?.subject, "bill:1:2026-12-08");
});

test("a prompt that warns is surer than one that informs", () => {
  const covered = run(data(), "2026-12-07")!;
  const short = run(data({ balancePence: 30_000 }), "2026-12-07")!;
  assert.ok(short.confidence > covered.confidence);
});

test("a payee name's links and exclamation marks never reach the card", () => {
  const watched: Alert = {
    id: 9,
    kind: "watched",
    raisedAt: "",
    payment: { madeOn: "2026-12-01", pence: -1_850, name: "EXAMPLE TAKEAWAY! www.example.test/offer" },
    detail: {},
  };
  const card = run(data({ bills: [] }), "2026-12-02", [watched]);
  assert.ok(card);
  assert.doesNotMatch(card.why, /!|example\.test/);
});

test("with nothing for Money to say, or no Money read, it stays quiet", () => {
  assert.equal(run(data(), "2026-12-02"), null, "the bill is days away");
  assert.equal(moneyLook.propose(snapshot()), null);
});
