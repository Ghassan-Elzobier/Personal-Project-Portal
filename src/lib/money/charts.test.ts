import { test } from "node:test";
import assert from "node:assert/strict";
import { chartGoals, MAX_SLICES, payChanges, payPie, wholePercents, withoutGoals } from "./charts.ts";
import type { BudgetCategory, BudgetData, Goal, Regular } from "./budget.ts";
import { forecast, YEAR_DAYS } from "./forecast.ts";
import { paydayMoves } from "./moves.ts";
import { withOngoing } from "./ongoing.ts";
import type { Bill } from "./recurring.ts";

// Made-up money around Monday 16 November 2026: £2,000 take-home on the last working
// day of each month, rent of £800, and a handful of smaller bills.
const TODAY = "2026-11-16";

const category = (key: string, name: string): BudgetCategory => ({
  key,
  name,
  kind: "bills",
  budgetPence: null,
  paidMonth: 0,
  spentWeek: 0,
  spentLastWeek: 0,
});
const CATEGORIES = [
  category("rent", "Rent"),
  category("energy", "Energy"),
  category("subscriptions", "Subscriptions"),
  category("gym", "Gym and fitness"),
  category("learning", "Learning and mentoring"),
  category("debts", "Debt repayments"),
];

let nextBill = 1;
const bill = (name: string, pence: number, category: string | null, o: Partial<Bill> = {}): Bill => {
  const id = nextBill++;
  return {
    id,
    ident: `example-${id}`,
    merchantKey: `example-${name.toLowerCase().replace(/\W+/g, "-")}`,
    bandPence: null,
    name,
    cadence: "monthly",
    anchorOn: "2026-11-03",
    expectedPence: pence,
    variable: false,
    category,
    status: "active",
    addedBy: "engine",
    createdAt: "",
    lastPaidOn: "2026-11-03",
    lastPence: pence,
    ...o,
  };
};
const goal = (o: Partial<Goal>): Goal => ({
  id: 1,
  name: "Example fund",
  kind: "saving",
  targetPence: 120_000,
  dueOn: null,
  repeatsYearly: false,
  held: "elsewhere",
  savedPence: 0,
  savedOn: "2026-11-01",
  aprBp: null,
  paymentPence: null,
  merchantKey: null,
  category: null,
  position: 1,
  status: "active",
  addedBy: "owner",
  movedPence: 0,
  spentPence: 0,
  ...o,
});
const regular = (o: Partial<Regular> = {}): Regular => ({
  costPence: 6_000,
  cadence: "monthly",
  setupPence: null,
  replacesMerchantKey: null,
  replaceOverlap: false,
  startOn: "2026-11-30",
  weekday: null,
  estimated: false,
  billId: null,
  payments: [],
  ...o,
});
const budget = (o: Partial<BudgetData> = {}): BudgetData => ({
  balancePence: 150_000,
  allowancePence: 15_000,
  bufferPence: 0,
  bufferFrom: null,
  paydayRule: "last-working-day",
  firstPayday: null,
  categories: CATEGORIES,
  unsortedWeek: 0,
  unsortedLastWeek: 0,
  income: [{ fromOn: "2026-11-01", pence: 200_000, grossYearPence: null }],
  bills: [
    bill("Example lettings", 80_000, "rent"),
    bill("Example energy", 6_000, "energy"),
    bill("Example gym", 12_000, "gym"),
    bill("Example stream", 800, "subscriptions"),
    bill("Example music", 600, "subscriptions"),
  ],
  goals: [goal({})],
  ...o,
});

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

test("whole percentages add up to 100, the largest remainders rounding up", () => {
  assert.deepEqual(wholePercents([1, 1, 1]), [34, 33, 33]);
  assert.equal(sum(wholePercents([12.4, 33.3, 54.3, 0.001])), 100);
  assert.deepEqual(wholePercents([0, 0]), [0, 0]);
});

test("the pie's slices add up to the pay over the period, in whole percentages that make 100", () => {
  const pie = payPie(budget(), TODAY, 91)!;
  // Paydays on 30 Nov, 31 Dec and 29 Jan fall in the 13 weeks.
  assert.equal(pie.payPence, 600_000);
  assert.equal(pie.overPence, 0);
  assert.ok(Math.abs(sum(pie.slices.map((s) => s.pence)) - pie.payPence) <= pie.slices.length);
  assert.equal(sum(pie.slices.map((s) => s.percent)), 100);
  assert.equal(sum(Object.values(pie.words)), 100);
  // Largest first.
  const pence = pie.slices.map((s) => s.pence);
  assert.deepEqual(
    pence,
    [...pence].sort((a, b) => b - a),
  );
});

test("a cost at 5% of the pay or more is a slice of its own, under its own name", () => {
  const pie = payPie(budget(), TODAY, 91)!;
  const names = pie.slices.map((s) => s.name);
  // £120 of £2,000 is 6%: the gym is its own slice, not Gym and fitness.
  assert.ok(names.includes("Example gym"), names.join(", "));
  assert.ok(!names.includes("Gym and fitness"));
  assert.ok(names.includes("Example lettings"));
  assert.ok(names.includes("Weekly spending"));
  // £120 a month on average.
  assert.equal(pie.slices.find((s) => s.name === "Example gym")!.monthlyPence, 12_000);
});

test("a group under 2% of the pay folds into Other, which lists what is in it", () => {
  const pie = payPie(budget(), TODAY, 91)!;
  assert.ok(!pie.slices.some((s) => s.name === "Subscriptions"));
  const other = pie.slices.find((s) => s.name === "Other")!;
  assert.deepEqual(
    other.items.map((i) => i.name),
    ["Example stream", "Example music"],
  );
});

test("costs over 2% that aren't 5% stay together under their Money category", () => {
  // £30 and £25 of learning: 2.75% together, neither 5%.
  const pie = payPie(
    budget({
      bills: [
        bill("Example lettings", 80_000, "rent"),
        bill("Example course", 3_000, "learning"),
        bill("Example mentor", 2_500, "learning"),
      ],
    }),
    TODAY,
    91,
  )!;
  const learning = pie.slices.find((s) => s.name === "Learning and mentoring")!;
  assert.deepEqual(
    learning.items.map((i) => i.name),
    ["Example course", "Example mentor"],
  );
});

test("past 8 slices, the smallest fold into Other", () => {
  const many = Array.from({ length: 12 }, (_, i) => bill(`Example bill ${i + 1}`, 6_000 + i * 100, `cat-${i}`));
  const pie = payPie(
    budget({ bills: many, categories: many.map((b, i) => category(`cat-${i}`, `Example group ${i + 1}`)) }),
    TODAY,
    91,
  )!;
  assert.equal(pie.slices.length, MAX_SLICES);
  assert.ok(pie.slices.some((s) => s.name === "Other"));
  assert.ok(pie.slices.some((s) => s.name === "Weekly spending"));
  assert.equal(sum(pie.slices.map((s) => s.percent)), 100);
});

test("saving goals go under Saving, a regular cost under its goal's category, or Regular costs", () => {
  const pie = payPie(
    withOngoing(
      budget({
        goals: [
          goal({ id: 1, name: "Example rainy day", targetPence: 30_000, dueOn: "2027-11-30" }),
          goal({ id: 2, name: "Example gift", kind: "sinking", targetPence: 24_000, dueOn: "2027-11-30", position: 2 }),
          goal({ id: 3, name: "Example class", kind: "recurring", targetPence: null, position: 3, regular: regular() }),
        ],
      }),
      TODAY,
    ),
    TODAY,
    YEAR_DAYS,
  )!;
  const saving = pie.slices.find((s) => s.name === "Saving")!;
  assert.deepEqual(saving.items.map((i) => i.name).sort(), ["Example gift", "Example rainy day"]);
  assert.ok(pie.slices.find((s) => s.name === "Regular costs")?.items.some((i) => i.name === "Example class"));
  assert.equal(sum(pie.slices.map((s) => s.percent)), 100);
});

test("when more goes out than the pay brings in, the slices are shares of what goes out", () => {
  const pie = payPie(budget({ income: [{ fromOn: "2026-11-01", pence: 70_000, grossYearPence: null }] }), TODAY, 91)!;
  assert.ok(pie.overPence > 0);
  assert.equal(pie.outPence - pie.payPence, pie.overPence);
  assert.ok(Math.abs(sum(pie.slices.map((s) => s.pence)) - pie.outPence) <= pie.slices.length);
  assert.ok(!pie.slices.some((s) => s.name === "Left over"));
  assert.equal(sum(pie.slices.map((s) => s.percent)), 100);
});

test("with no pay planned there is no pie", () => {
  assert.equal(payPie(budget({ income: [] }), TODAY, 91), null);
});

test("the goals the charts can leave out are the active ones that aren't debts", () => {
  const data = budget({
    goals: [
      goal({ id: 1 }),
      goal({ id: 2, kind: "debt", savedPence: 50_000 }),
      goal({ id: 3, status: "paused" }),
      goal({ id: 4, kind: "recurring", regular: regular(), position: 0 }),
    ],
  });
  assert.deepEqual(
    chartGoals(data).map((g) => g.id),
    [4, 1],
  );
});

test("leaving a saving goal out gives the charts its share back: the pie has no slice for it, the balance ends higher", () => {
  const data = budget({ goals: [goal({ id: 7, name: "Example trip", targetPence: 240_000, dueOn: "2027-05-31" })] });
  const withIt = payPie(data, TODAY, 91)!;
  const without = payPie(withoutGoals(data, [7]), TODAY, 91)!;
  assert.ok(withIt.slices.some((s) => s.name === "Example trip"));
  assert.ok(!without.slices.some((s) => s.name === "Example trip" || s.name === "Saving"));
  assert.equal(without.words.goals, 0);
  // Held elsewhere, its share leaves the account each payday: without it, the balance stays.
  const end = (d: BudgetData) => forecast(d, TODAY, 91, paydayMoves(d, TODAY))!.points.at(-1)!.pence;
  assert.ok(end(withoutGoals(data, [7])) > end(data));
  // The goal itself is untouched in the budget as read.
  assert.equal(data.goals!.length, 1);
});

test("leaving a regular cost out drops its cost and the bill it replaces counts again", () => {
  const old = bill("Example old gym", 3_000, "gym");
  const read = budget({
    bills: [bill("Example lettings", 80_000, "rent"), old],
    goals: [
      goal({
        id: 5,
        name: "Example new gym",
        kind: "recurring",
        targetPence: null,
        category: "gym",
        regular: regular({ replacesMerchantKey: old.merchantKey }),
      }),
    ],
  });
  const withIt = withOngoing(read, TODAY);
  assert.ok(withIt.bills!.some((b) => b.name === "Example new gym"));
  assert.ok(withIt.bills!.find((b) => b.id === old.id)!.endsOn);
  const pie = payPie(withIt, TODAY, YEAR_DAYS)!;
  // Its own category, the goal's: Gym and fitness.
  assert.ok(pie.slices.find((s) => s.name === "Gym and fitness")?.items.some((i) => i.name === "Example new gym"));

  const without = withOngoing(withoutGoals(read, [5]), TODAY);
  assert.ok(!without.bills!.some((b) => b.name === "Example new gym"));
  assert.equal(without.bills!.find((b) => b.id === old.id)!.endsOn, undefined);
  const after = payPie(without, TODAY, YEAR_DAYS)!;
  assert.ok(!after.slices.some((s) => s.items.some((i) => i.name === "Example new gym")));
  // £30 of £2,000 is under 2%: it counts again, in Other.
  assert.ok(after.slices.find((s) => s.name === "Other")?.items.some((i) => i.name === "Example old gym"));
});

test("a debt is never left out, even when asked", () => {
  const data = budget({ goals: [goal({ id: 2, kind: "debt", savedPence: 50_000, paymentPence: 5_000 })] });
  assert.equal(withoutGoals(data, [2]), data);
});

test("over a year, the pay is the first payday's and each change after it", () => {
  assert.deepEqual(
    payChanges([
      { day: "2026-11-30", pence: 200_000 },
      { day: "2026-12-31", pence: 200_000 },
      { day: "2027-01-29", pence: 250_000 },
      { day: "2027-02-26", pence: 250_000 },
    ]),
    [
      { day: "2026-11-30", pence: 200_000 },
      { day: "2027-01-29", pence: 250_000 },
    ],
  );
});
