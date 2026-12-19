import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetView, type BudgetData, type Goal } from "./budget.ts";
import { FORECAST_DAYS, forecast } from "./forecast.ts";
import { paydayMoves } from "./moves.ts";
import { planNumbers } from "./plan.ts";
import type { Bill } from "./recurring.ts";

// Made-up money, today Wednesday 18 November 2026: £1,000 in the bank, rent of £500 on
// the 8th, pay of £1,306 from 31 December, £150 a week, and a saver held elsewhere.
const TODAY = "2026-11-18";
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
const saver: Goal = {
  id: 7,
  name: "Holiday",
  kind: "saving",
  targetPence: 20_000,
  dueOn: null,
  repeatsYearly: false,
  held: "elsewhere",
  savedPence: 0,
  savedOn: TODAY,
  aprBp: null,
  paymentPence: 20_000,
  merchantKey: null,
  category: null,
  position: 1,
  status: "active",
  addedBy: "owner",
  movedPence: 0,
  spentPence: 0,
};
const data: BudgetData = {
  balancePence: 100_000,
  allowancePence: 15_000,
  bufferPence: 0,
  bufferFrom: null,
  paydayRule: "last-working-day",
  firstPayday: "2026-12-31",
  categories: [],
  unsortedWeek: 0,
  unsortedLastWeek: 0,
  planned: [],
  bills: [rent],
  income: [{ fromOn: "2026-12-31", pence: 130_600, grossYearPence: null }],
  lastPay: null,
  goals: [saver],
};

test("planNumbers gives the view and the forecast each reader used to work out by hand", () => {
  const plan = planNumbers(data, TODAY);
  assert.deepEqual(plan.view, budgetView(data, TODAY));
  assert.deepEqual(plan.forecast, forecast(data, TODAY, FORECAST_DAYS, paydayMoves(data, TODAY)));
  // The saver's payday move is in it, so the forecast is not the one without moves.
  assert.ok(plan.forecast);
  assert.notDeepEqual(plan.forecast, forecast(data, TODAY, FORECAST_DAYS));
});
