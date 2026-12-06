import { test } from "node:test";
import assert from "node:assert/strict";
import { emergencyMonthly, suggestGoals } from "./allocate.ts";
import { budgetView, essentialMonthly, fixedMonthly, type BudgetCategory, type BudgetData } from "./budget.ts";
import type { Bill } from "./recurring.ts";

// The suggested emergency fund counts groceries and essentials as they are really spent:
// with no budget set, at their typical month (the median of the months paid in, needing 3
// of the last 6 full ones), the rule bills already follow. Made-up money; today
// Wednesday 18 November 2026.
const TODAY = "2026-11-18";

const cat = (key: string, kind: string, budgetPence: number | null, months?: number[]): BudgetCategory => ({
  key,
  name: key,
  kind,
  budgetPence,
  paidMonth: 0,
  spentWeek: 0,
  spentLastWeek: 0,
  months,
});
const rentBill: Bill = {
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
const data = (categories: BudgetCategory[]): BudgetData => ({
  balancePence: 300_000,
  allowancePence: 0,
  bufferPence: 0,
  bufferFrom: null,
  paydayRule: "last-working-day",
  firstPayday: null,
  categories,
  unsortedWeek: 0,
  unsortedLastWeek: 0,
  bills: [rentBill],
  income: [{ fromOn: "2026-11-30", pence: 200_000, grossYearPence: null }],
  lastPay: null,
  goals: [],
});
const FOOD = [0, 0, 30_000, 32_000, 28_000, 31_000];
const fund = (d: BudgetData) => suggestGoals(d, TODAY).find((g) => g.name === "Emergency fund")?.targetPence;

test("groceries with no budget count at their typical month in the emergency fund", () => {
  const groceries = cat("groceries", "groceries", null, FOOD);
  assert.deepEqual(essentialMonthly(groceries), { pence: 30_500, source: "typical", paidMonths: 4 });
  const d = data([groceries]);
  // Rent £500 plus groceries' median £305: £805 a month, three times over is £2,415, up to £2,500.
  assert.equal(emergencyMonthly(d), 80_500);
  assert.equal(fund(d), Math.ceil((80_500 * 3) / 10_000) * 10_000);
  assert.equal(fund(d), 250_000);
});

test("a budget set still wins, and too few months or a discretionary category count nothing", () => {
  assert.deepEqual(essentialMonthly(cat("groceries", "groceries", 25_000, FOOD)), {
    pence: 25_000,
    source: "budget",
    paidMonths: 0,
  });
  assert.equal(essentialMonthly(cat("groceries", "groceries", 0, FOOD)), null, "a budget of 0 counts nothing");
  assert.equal(essentialMonthly(cat("transport", "essentials", null, [0, 0, 0, 0, 8_000, 9_000])), null);
  assert.equal(essentialMonthly(cat("eating-out", "discretionary", null, FOOD)), null);
  assert.equal(emergencyMonthly(data([cat("groceries", "groceries", 0, FOOD)])), 50_000);
  assert.equal(emergencyMonthly(data([cat("eating-out", "discretionary", null, FOOD)])), 50_000);
  assert.equal(emergencyMonthly(data([cat("groceries", "groceries", 25_000, FOOD)])), 75_000);
});

test("safe-to-spend still leaves groceries with no budget flexible", () => {
  const groceries = cat("groceries", "groceries", null, FOOD);
  assert.equal(fixedMonthly(groceries), null);
  const d = { ...data([groceries]), bills: [] };
  assert.equal(budgetView(d, TODAY).safe, budgetView({ ...d, categories: [] }, TODAY).safe);
});
