import { test } from "node:test";
import assert from "node:assert/strict";
import { assign, sizeCooks, type Cook, type Routine, type WeekPlan } from "./planner.ts";
import { weekNeeds } from "./shopping.ts";

// The owner can set how many portions a planned cook makes. The planner keeps that
// number, the extra portions feed the meals after its session, and later sessions
// make that many fewer, so the shopping list buys less for them.

const routine: Routine = { breakfast: 360, lunch: 750, shake: 960, dinner: 1140, maxRepeat: 3, lunchAtWork: false };
const KCAL = 3000;
// A made-up week from Sunday 15 Nov 2026: meatballs on Sunday, chicken parmigiana on Tuesday.
const week = (meatballs: Partial<Cook> = {}): WeekPlan => ({
  start: "2026-11-15",
  cooks: [
    { id: "m", recipe: "meatballs", date: "2026-11-15", start: 780, portions: 0, scale: 1, ...meatballs },
    { id: "p", recipe: "chicken-parm", date: "2026-11-17", start: 1080, portions: 0, scale: 1 },
  ],
  breakfast: "bagel-ham",
  shake: "raspberry-shake",
  fresh: [],
  out: [],
});
const sized = (plan: WeekPlan): WeekPlan => ({ ...plan, cooks: sizeCooks(plan, routine, KCAL) });
const of = (plan: WeekPlan, id: string) => plan.cooks.find((c) => c.id === id)!.portions;
const meals = (plan: WeekPlan) =>
  assign(plan, routine, [], KCAL).filter((p) => (p.slot === "lunch" || p.slot === "dinner") && p.date >= plan.start);

test("a cook with portions set keeps them, and the next session makes fewer for the meals they feed", () => {
  const before = sized(week());
  // Sunday's meatballs feed Sunday dinner to Tuesday lunch: four meals.
  assert.equal(of(before, "m"), 4);
  const after = sized(week({ set: 6 }));
  assert.equal(of(after, "m"), 6);
  // The two extra portions feed Tuesday's session's first meals, so it makes two fewer.
  assert.equal(of(after, "p"), of(before, "p") - 2);
  const placed = meals(after);
  assert.equal(placed.filter((p) => p.cookId === "m").length, 6);
  // Every meal after the first cook still has food.
  assert.ok(placed.filter((p) => p.id !== "2026-11-15:lunch").every((p) => p.source !== "none"));
});

test("the shopping list buys less for the smaller later cook", () => {
  const need = (plan: WeekPlan) =>
    new Map(weekNeeds(plan, assign(plan, routine, [], KCAL)).map((n) => [n.item, n.qty]));
  const was = need(sized(week()));
  const now = need(sized(week({ set: 6 })));
  assert.ok(now.get("chicken-breast")! < was.get("chicken-breast")!);
  assert.ok(now.get("beef-mince")! > was.get("beef-mince")!);
});

test("fewer portions set than the session's days take leave those meals to later food or empty", () => {
  const after = sized(week({ set: 2 }));
  assert.equal(of(after, "m"), 2);
  assert.equal(of(after, "p"), of(sized(week()), "p"));
});

test("a later session never goes under two portions for extra ones set before it", () => {
  const after = sized(week({ set: 20 }));
  assert.equal(of(after, "m"), 20);
  assert.equal(of(after, "p"), 2);
});
