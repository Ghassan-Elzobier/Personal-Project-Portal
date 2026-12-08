import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PROFILE } from "./profile.ts";
import { plannedShortfall, proteinShortfall } from "./nutrition.ts";
import { sizeCooks, type WeekPlan } from "./planner.ts";
import { buildState, effort, type LifeRaw, type MealLog } from "./state.ts";

// Which days fall short on protein: the plan ahead and the weekly score use the same
// line, so they never disagree. Made-up food and a made-up profile.

test("a day's protein shortfall is the grams under target, and none from 90% of it or with no target", () => {
  assert.equal(proteinShortfall(150, 160), 0);
  assert.equal(proteinShortfall(144, 160), 0, "exactly 90% counts as hit");
  assert.equal(proteinShortfall(140, 160), 20);
  assert.equal(proteinShortfall(140, null), 0);
  assert.equal(proteinShortfall(0, 0), 0);
});

test("a planned day is judged from its meals, but not with a meal eaten out and not logged", () => {
  const meal = (protein: number, source = "cook") => ({ kcal: protein ? 600 : 0, protein, source });
  assert.equal(plannedShortfall([meal(30), meal(35), meal(30), meal(35)], 160), 30);
  assert.equal(plannedShortfall([meal(40), meal(40), meal(40), meal(30)], 160), 0);
  // Nothing planned in a slot: it brings no protein, so the day shows short.
  assert.equal(plannedShortfall([meal(40), meal(40), meal(40), meal(0, "none")], 160), 40);
  // Eating out: that meal's protein is unknown until it is logged, so the day is not called short.
  assert.equal(plannedShortfall([meal(30), meal(35), meal(30), meal(0, "out")], 160), 0);
  assert.equal(plannedShortfall([meal(30), meal(35), meal(30), meal(20, "out")], 160), 45);
  assert.equal(plannedShortfall([], 160), 0);
  assert.equal(plannedShortfall([meal(10)], null), 0);
});

const profile = {
  ...DEFAULT_PROFILE,
  body: { sex: "male", birthYear: 1997, heightCm: 180 },
};
const week: WeekPlan = {
  start: "2026-11-15",
  cooks: [
    { id: "a", recipe: "bolognese", date: "2026-11-15", start: 990, portions: 0, scale: 1 },
    { id: "b", recipe: "cottage-pie", date: "2026-11-15", start: 990, portions: 0, scale: 1 },
  ],
  breakfast: "bagel-ham",
  shake: "raspberry-shake",
  fresh: [],
  out: [],
  createdOn: "2026-11-15",
};
const raw = (meals: MealLog[]): LifeRaw => ({
  profile,
  weights: [{ day: "2026-11-16", kg: 65 }],
  plans: [{ start: week.start, data: { ...week, cooks: sizeCooks(week, profile.routine as never, 2700) } }],
  meals,
  batches: [],
  ratings: [],
  lastHad: {},
  stock: [],
  products: [],
  sessions: [],
  sets: [],
});

test("the weekly score counts a protein day as hit exactly when it has no shortfall", () => {
  const MONDAY = "2026-11-16";
  const goal = buildState(raw([]), "2026-11-17").targets?.protein;
  assert.ok(goal, "the made-up profile has targets");
  const day = (protein: number): MealLog[] => [
    { day: MONDAY, slot: "dinner", status: "eaten", recipe: null, batchGid: null, kcal: 2600, protein, note: null },
  ];
  const hitAt = Math.ceil(goal * 0.9);
  for (const protein of [hitAt - 1, hitAt, goal]) {
    const s = buildState(raw(day(protein)), "2026-11-17");
    assert.equal(
      effort(s, MONDAY).protein.hit,
      proteinShortfall(protein, goal) === 0 ? 1 : 0,
      `${protein} g of ${goal} g`,
    );
  }
  assert.equal(effort(buildState(raw(day(hitAt - 1)), "2026-11-17"), MONDAY).protein.hit, 0);
  assert.equal(effort(buildState(raw(day(hitAt)), "2026-11-17"), MONDAY).protein.hit, 1);
});
