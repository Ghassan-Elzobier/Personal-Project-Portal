import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate, suggestGoals } from "./allocate.ts";
import { decide } from "./autopilot.ts";
import { budgetView, parseGoal, type BudgetData, type Goal, type Regular } from "./budget.ts";
import { forecast, FORECAST_DAYS } from "./forecast.ts";
import { startedGoals, tickGoals, withoutLeftOut } from "./left-out.ts";
import { paydayMoves } from "./moves.ts";
import { withOngoing } from "./ongoing.ts";
import type { Bill } from "./recurring.ts";

// Made-up money. Today is Monday 4 January 2027: the 31 December payday has been, and
// the week is the engine's to fix. An emergency fund in a saver, a Christmas pot kept in
// the account with £300 in it, and £2,280 take-home.
const TODAY = "2027-01-04";
const goal = (o: Partial<Goal>): Goal => ({
  id: 1,
  name: "Example fund",
  kind: "saving",
  targetPence: 430_000,
  dueOn: null,
  repeatsYearly: false,
  held: "elsewhere",
  savedPence: 0,
  savedOn: "2026-12-01",
  aprBp: null,
  paymentPence: null,
  merchantKey: "example-saver",
  category: null,
  position: 1,
  status: "active",
  addedBy: "owner",
  movedPence: 0,
  spentPence: 0,
  ...o,
});
const pot = (o: Partial<Goal> = {}) =>
  goal({
    id: 2,
    name: "Example pot",
    kind: "sinking",
    targetPence: 60_000,
    dueOn: "2027-12-01",
    held: "account",
    savedPence: 30_000,
    merchantKey: null,
    position: 2,
    ...o,
  });
const bill = (o: Partial<Bill> = {}): Bill => ({
  id: 9,
  ident: "example-9",
  merchantKey: "example-old-gym",
  bandPence: null,
  name: "Example old gym",
  cadence: "monthly",
  anchorOn: "2026-12-10",
  expectedPence: 3_000,
  variable: false,
  category: null,
  status: "active",
  addedBy: "engine",
  createdAt: "",
  lastPaidOn: "2026-12-10",
  lastPence: 3_000,
  ...o,
});
const regular = (o: Partial<Regular> = {}): Regular => ({
  costPence: 6_000,
  cadence: "monthly",
  setupPence: null,
  replacesMerchantKey: "example-old-gym",
  replaceOverlap: false,
  startOn: "2027-01-29",
  weekday: null,
  estimated: false,
  billId: null,
  payments: [],
  ...o,
});
const cost = (o: Partial<Goal> = {}, r: Partial<Regular> = {}) =>
  goal({
    id: 3,
    name: "Example new gym",
    kind: "recurring",
    targetPence: null,
    position: 3,
    regular: regular(r),
    ...o,
  });

const data = (goals: Goal[], o: Partial<BudgetData> = {}): BudgetData => ({
  balancePence: 150_000,
  allowancePence: 16_000,
  bufferPence: 0,
  bufferFrom: null,
  paydayRule: "last-working-day",
  firstPayday: "2026-12-31",
  categories: [],
  unsortedWeek: 0,
  unsortedLastWeek: 10_000,
  income: [{ fromOn: "2026-12-31", pence: 228_000, grossYearPence: null }],
  bills: [bill()],
  weeklyFloorPence: 12_000,
  weekAmount: null,
  goals,
  ...o,
});
const fresh = { lastWeekClosed: "2026-12-21", lastPaydayDone: "2026-11-30" };

/** The budget with the pot unticked, and the same budget without the pot at all. */
const pair = () => ({
  off: withOngoing(data([goal({}), pot({ leftOut: true }), cost()]), TODAY),
  gone: withOngoing(data([goal({}), cost()]), TODAY),
  all: withOngoing(data([goal({}), pot(), cost()]), TODAY),
});

test("a goal the budget says is left out is read as left out", () => {
  assert.equal(parseGoal({ id: 2, kind: "saving", in_charts: false }).leftOut, true);
  assert.equal(parseGoal({ id: 2, kind: "saving" }).leftOut, undefined);
});

test("with a goal unticked, safe-to-spend and This week equal those of the budget without it", () => {
  const { off, gone, all } = pair();
  const v = budgetView(off, TODAY);
  assert.equal(v.safe, budgetView(gone, TODAY).safe);
  assert.deepEqual(v.week, budgetView(gone, TODAY).week);
  // Its £300 set aside in the account is spendable again.
  assert.equal(v.safe! - budgetView(all, TODAY).safe!, 30_000);
});

test("with a goal unticked, the payday share-out equals the one without it", () => {
  const { off, gone } = pair();
  const plan = allocate(off, "2026-12-31")!;
  assert.deepEqual(plan, allocate(gone, "2026-12-31"));
  assert.ok(!plan.shares.some((s) => s.id === 2));
});

test("with a goal unticked, the autopilot fixes the week and sets money aside as without it", () => {
  const { off, gone, all } = pair();
  const { apply } = decide(off, fresh, [], TODAY);
  assert.deepEqual(apply, decide(gone, fresh, [], TODAY).apply);
  // Nothing set aside for it, nor any transfer checked.
  assert.ok(!(apply.set_aside ?? []).some((a) => a.goal === 2));
  assert.ok(decide(all, fresh, [], TODAY).apply.set_aside?.some((a) => a.goal === 2));
  assert.ok(apply.week_amount);
});

test("with a goal unticked, the forecast equals the one without it", () => {
  const { off, gone } = pair();
  const f = (d: BudgetData) => forecast(d, TODAY, FORECAST_DAYS, paydayMoves(d, TODAY));
  assert.deepEqual(f(off), f(gone));
});

test("unticking a regular cost that replaces a bill brings that bill back", () => {
  const on = withOngoing(data([cost()]), TODAY);
  assert.ok(on.bills!.find((b) => b.id === 9)!.endsOn);
  const off = withOngoing(data([cost({ leftOut: true })]), TODAY);
  assert.equal(off.bills!.find((b) => b.id === 9)!.endsOn, undefined);
  assert.ok(!off.bills!.some((b) => b.name === "Example new gym"));
  assert.deepEqual(
    off.leftOut!.map((g) => g.id),
    [3],
  );
});

test("a debt or a regular cost that has started stays in, whatever the tick says", () => {
  const debt = goal({ id: 4, kind: "debt", savedPence: 50_000, paymentPence: 5_000, leftOut: true });
  const begun = cost({ leftOut: true }, { startOn: "2026-12-29" });
  const read = data([debt, begun]);
  assert.equal(withoutLeftOut(read, TODAY), read);
  assert.deepEqual(tickGoals(read, TODAY), []);
  assert.deepEqual(
    startedGoals(read, TODAY).map((g) => g.id),
    [3],
  );
  // Adopted, its bill was found: started too.
  assert.ok(startedGoals(data([cost({}, { billId: 9, startOn: null })]), TODAY).length === 1);
});

test("the ticks still list a goal left out, in order, and reading twice changes nothing", () => {
  const read = data([goal({}), pot({ leftOut: true }), cost()]);
  const once = withOngoing(read, TODAY);
  assert.deepEqual(
    tickGoals(once, TODAY).map((g) => g.id),
    [1, 2, 3],
  );
  assert.deepEqual(withoutLeftOut(once, TODAY), once);
  assert.deepEqual(
    (withOngoing(once, TODAY).leftOut ?? []).map((g) => g.id),
    [2],
  );
});

test("a goal left out isn't suggested again", () => {
  const off = withOngoing(
    data([goal({ name: "Emergency fund", leftOut: true })], {
      categories: [
        {
          key: "groceries",
          name: "Groceries",
          kind: "groceries",
          budgetPence: 30_000,
          paidMonth: 0,
          spentWeek: 0,
          spentLastWeek: 0,
        },
      ],
    }),
    TODAY,
  );
  assert.ok(!suggestGoals(off, TODAY).some((s) => s.name === "Emergency fund"));
});
