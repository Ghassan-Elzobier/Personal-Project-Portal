import { test } from "node:test";
import assert from "node:assert/strict";
import { shareOut, suggestGoals } from "./allocate.ts";
import {
  billedCategories,
  budgetView,
  type BudgetCategory,
  type BudgetData,
  type Goal,
  type Regular,
  typicalCosts,
} from "./budget.ts";
import { forecast } from "./forecast.ts";
import { withCost } from "./ongoing.ts";
import { parseBill, type Bill } from "./recurring.ts";

// Sorting a bill into Subscriptions changes where it's listed, never how much Money
// counts. Made-up money: a £30 monthly broadband bill on the 25th, not paid yet this
// month, and a £30 budget on Broadband and phone. Today Wednesday 18 November 2026.
const TODAY = "2026-11-18";

const category = (key: string, name: string, o: Partial<BudgetCategory> = {}): BudgetCategory => ({
  key,
  name,
  kind: "bills",
  budgetPence: null,
  paidMonth: 0,
  spentWeek: 0,
  spentLastWeek: 0,
  ...o,
});

const broadband = (o: Partial<Bill> = {}): Bill => ({
  id: 7,
  ident: "example-broadband",
  merchantKey: "example-broadband",
  bandPence: null,
  name: "Example Broadband",
  cadence: "monthly",
  anchorOn: "2026-10-25",
  expectedPence: 3_000,
  variable: false,
  category: "broadband-phone",
  status: "active",
  addedBy: "engine",
  createdAt: "",
  lastPaidOn: "2026-10-25",
  lastPence: 3_000,
  ...o,
});

/** The same bill sorted: its category is Subscriptions, its payments still land in Broadband and phone. */
const sorted = (o: Partial<Bill> = {}) => broadband({ category: "subscriptions", covers: ["broadband-phone"], ...o });

const plan = (bill: Bill, o: Partial<BudgetData> = {}): BudgetData => ({
  balancePence: 100_000,
  allowancePence: 10_000,
  bufferPence: 0,
  bufferFrom: null,
  paydayRule: "last-working-day",
  firstPayday: null,
  categories: [
    category("broadband-phone", "Broadband and phone", { budgetPence: 3_000 }),
    category("subscriptions", "Subscriptions"),
    category("groceries", "Groceries", { kind: "groceries", budgetPence: 20_000 }),
  ],
  unsortedWeek: 0,
  unsortedLastWeek: 0,
  bills: [bill],
  income: [{ fromOn: "2026-01-01", pence: 150_000, grossYearPence: null }],
  goals: [],
  ...o,
});

test("a sorted bill still covers the category its payments land in", () => {
  assert.deepEqual([...billedCategories([sorted()])].sort(), ["broadband-phone", "subscriptions"]);
});

test("safe-to-spend counts a sorted bill once, as before it was sorted", () => {
  const before = budgetView(plan(broadband()), TODAY);
  const after = budgetView(plan(sorted()), TODAY);
  assert.deepEqual(
    after.stillToPay.map((c) => c.key),
    ["bill-7"],
  );
  assert.equal(after.safe, before.safe);
  assert.equal(after.onTrack, before.onTrack);
});

test("the forecast takes a sorted bill once a month, as before it was sorted", () => {
  const before = forecast(plan(broadband()), TODAY)!;
  const after = forecast(plan(sorted()), TODAY)!;
  assert.deepEqual(after.points, before.points);
});

test("the payday share-out counts a sorted bill once, as before it was sorted", () => {
  const before = shareOut(plan(broadband()), "2026-11-30", 150_000);
  const after = shareOut(plan(sorted()), "2026-11-30", 150_000);
  assert.equal(after.commitments, before.commitments);
  assert.equal(after.commitments, 3_000);
});

test("a typical month isn't listed for the category a sorted bill's payments land in", () => {
  const typical = [0, 3_000, 3_000, 3_000, 3_000, 3_000];
  const categories = [category("broadband-phone", "Broadband and phone", { months: typical })];
  assert.deepEqual(typicalCosts(plan(sorted(), { categories }), TODAY), []);
  // Without a bill covering it, it would be.
  assert.equal(typicalCosts(plan(sorted({ status: "ended" }), { categories }), TODAY).length, 1);
});

test("the emergency fund counts a sorted bill once, as before it was sorted", () => {
  const fund = (b: Bill) => suggestGoals(plan(b), TODAY).find((g) => g.name === "Emergency fund")!.targetPence;
  assert.equal(fund(sorted()), fund(broadband()));
});

test("a sorted bill whose payments land in no other bills category changes nothing", () => {
  const alone = sorted({ covers: [] });
  assert.deepEqual([...billedCategories([alone])], ["subscriptions"]);
  // Broadband and phone has no bill now, so its budget counts as it did before the fix.
  assert.deepEqual(
    budgetView(plan(alone), TODAY).stillToPay.map((c) => c.key),
    ["bill-7", "broadband-phone"],
  );
});

test("a bill read from the database brings back the categories it covers", () => {
  const row = { id: 7, cadence: "monthly", category: "subscriptions", status: "active" };
  assert.deepEqual(parseBill({ ...row, covers: ["broadband-phone"] }).covers, ["broadband-phone"]);
  assert.deepEqual(parseBill({ ...row, covers: null }).covers, []);
  assert.equal("covers" in parseBill(row), false);
});

const regular: Regular = {
  costPence: 2_500,
  cadence: "monthly",
  setupPence: null,
  replacesMerchantKey: "example-broadband",
  replaceOverlap: false,
  startOn: null,
  weekday: null,
  estimated: false,
  billId: null,
  payments: [],
};

const cheaper: Goal = {
  id: 4,
  name: "Example Fibre",
  kind: "recurring",
  targetPence: null,
  dueOn: null,
  repeatsYearly: false,
  held: "account",
  savedPence: 0,
  savedOn: TODAY,
  aprBp: null,
  paymentPence: null,
  merchantKey: null,
  category: null,
  position: 1,
  status: "active",
  addedBy: "owner",
  movedPence: 0,
  spentPence: 0,
  regular,
};

test("a regular cost that replaces a sorted bill covers what that bill covered", () => {
  const taken = withCost(plan(sorted()), cheaper, "2026-12-01", TODAY);
  const made = taken.bills!.find((b) => b.merchantKey === "goal-4")!;
  assert.equal(made.category, null);
  assert.deepEqual(made.covers, ["subscriptions", "broadband-phone"]);
  // Once the old bill has ended, the category's budget doesn't come back on top of the new cost.
  const ended = { ...taken, bills: taken.bills!.map((b) => (b.id === 7 ? { ...b, status: "ended" as const } : b)) };
  assert.equal(billedCategories(ended.bills).has("broadband-phone"), true);
  assert.equal(
    budgetView(ended, TODAY).stillToPay.some((c) => c.key === "broadband-phone"),
    false,
  );
});
