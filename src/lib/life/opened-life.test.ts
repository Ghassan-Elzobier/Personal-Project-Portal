import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_RULES } from "./allergens.ts";
import { itemCost, weekCost, type ComboItem, type Kitchen } from "./combo.ts";
import { afterTaking, takenFromStock } from "./cooked.ts";
import { INGREDIENTS, type Ingredient } from "./ingredients.ts";
import { DEFAULT_PROFILE, plannerRoutine } from "./profile.ts";
import type { Cook } from "./planner.ts";
import {
  buildList,
  freezeDue,
  fromKitchen,
  openedPacks,
  openedRest,
  opensShort,
  packsOf,
  splitTrips,
  withPacks,
  type Need,
  type Pack,
  type StockRow,
} from "./shopping.ts";
import { suggestWeek } from "./suggest.ts";

// What is left of a pack once it is opened keeps only as long as its label says:
// the sooner of the pack's own date and its first use plus its opened life. A
// made-up kitchen in the meal week from Sunday 15 to Saturday 21 November 2026.

const MON = "2026-11-16";
const TUE = "2026-11-17";
const WED = "2026-11-18";
const THU = "2026-11-19";
const FRI = "2026-11-20";
const SAT = "2026-11-21";
const row = (item: string, packs: Pack[]): StockRow =>
  withPacks({ item, qty: 0, status: null, goodUntil: null, packs: [] }, packs);
const need = (item: string, ...at: [string, number][]): Need => ({
  item,
  qty: at.reduce((t, [, q]) => t + q, 0),
  firstUse: at.map(([d]) => d).sort()[0],
  uses: ["Made-up dish"],
  at: at.map(([date, qty]) => ({ date, qty, use: "Made-up dish" })),
});
/** A made-up dip in 200 g tubs that keeps 3 days once opened and doesn't freeze. */
const DIP: Ingredient = {
  key: "made-up-dip",
  name: "Made-up dip",
  aisle: "Dairy",
  per100: { kcal: 100, protein: 5, fat: 5, carbs: 5 },
  source: "Typical label",
  unit: "g",
  pack: { qty: 200, unit: "g", pence: 150 },
  storage: "cupboard",
  opened: 3,
  freezes: false,
  search: "made-up dip",
};

test("catalogue ingredients carry an opened life beside keeps, from their labels", () => {
  const labels: Record<string, number> = {
    ham: 2,
    "pork-sausages": 2,
    passata: 2,
    "double-cream": 3,
    "coconut-milk": 3,
    parmesan: 5,
    "chopped-tomatoes": 2,
  };
  for (const [key, days] of Object.entries(labels)) assert.equal(INGREDIENTS.get(key)?.opened, days, `'${key}'`);
  for (const i of INGREDIENTS.values()) {
    if (i.opened === undefined) continue;
    assert.ok(!i.staple, `'${i.key}' is not a staple`);
    assert.ok(i.opened < (i.keeps ?? Infinity), `'${i.key}' keeps less long opened than unopened`);
  }
  // Double cream says "do not freeze", so its opened rest can only be finished or binned.
  assert.equal(opensShort(INGREDIENTS.get("double-cream")!), true);
  assert.equal(opensShort(INGREDIENTS.get("ham")!), false);
});

test("once opened, the rest is good until the sooner of its own date and the first use plus its opened life", () => {
  // A tin in the cupboard has no date; opened on Monday, its 250 ml rest keeps until Thursday.
  assert.deepEqual(openedRest("coconut-milk", { qty: 250, goodUntil: null }, MON), { qty: 250, goodUntil: THU });
  // Ham good until Saturday, opened Monday: good until Wednesday.
  assert.deepEqual(openedRest("ham", { qty: 150, goodUntil: SAT }, MON), { qty: 150, goodUntil: WED });
  // Cream good until Tuesday: its own date comes first, so nothing moves.
  assert.equal(openedRest("double-cream", { qty: 200, goodUntil: TUE }, MON), null);
  // Two tins, one used whole: the other is still sealed. Of 600 ml, 200 ml is an open tin.
  assert.equal(openedRest("coconut-milk", { qty: 400, goodUntil: null }, MON), null);
  assert.deepEqual(openedRest("coconut-milk", { qty: 600, goodUntil: null }, MON), { qty: 200, goodUntil: THU });
  // Food with no opened life, and food in the freezer, keep as they were.
  assert.equal(openedRest("chicken-thigh", { qty: 300, goodUntil: SAT }, MON), null);
  assert.equal(openedRest("ham", { qty: 100, goodUntil: null }, MON), null);
});

test("a cook that opens a pack moves its rest onto the sooner date, and Undo moves it back", () => {
  const tins = row("coconut-milk", [{ qty: 400, goodUntil: null }]);
  const taken = takenFromStock([{ item: "coconut-milk", qty: 150 }], [tins], MON);
  assert.deepEqual(taken, [
    { item: "coconut-milk", qty: 150, good_until: null },
    { item: "coconut-milk", qty: 250, good_until: null },
    { item: "coconut-milk", qty: -250, good_until: THU },
  ]);
  const after = afterTaking([tins], taken);
  assert.deepEqual(packsOf(after[0]), [{ qty: 250, goodUntil: THU }]);
  // Undo (life_stock_move with the opposite sign) puts all 400 ml back in the sealed tin.
  const undone = afterTaking(
    after,
    taken.map((t) => ({ ...t, qty: -t.qty })),
  );
  assert.deepEqual(packsOf(undone[0]), [{ qty: 400, goodUntil: null }]);
  // A second cook the same day takes from the open tin first, and opens nothing more.
  assert.deepEqual(takenFromStock([{ item: "coconut-milk", qty: 100 }], after, MON), [
    { item: "coconut-milk", qty: 100, good_until: THU },
  ]);
});

test("the freeze prompt comes on the opened rest's last good day, not the pack's", () => {
  const cheese = row("parmesan", [{ qty: 200, goodUntil: "2026-12-10" }]);
  const after = afterTaking([cheese], takenFromStock([{ item: "parmesan", qty: 50 }], [cheese], MON));
  assert.deepEqual(packsOf(after[0]), [{ qty: 150, goodUntil: SAT }]);
  assert.deepEqual(freezeDue(after, [], FRI), []);
  assert.deepEqual(freezeDue(after, [], SAT), [{ item: "parmesan", qty: 150, goodUntil: SAT }]);
});

test("a later use past the opened life is not covered by the opened pack", () => {
  const tins = row("coconut-milk", [{ qty: 400, goodUntil: null }]);
  // Monday and Wednesday: one tin does both.
  assert.deepEqual(fromKitchen(need("coconut-milk", [MON, 150], [WED, 150]), tins).left, []);
  // Monday and Friday: the rest went off on Thursday, so Friday is still to buy for.
  const late = fromKitchen(need("coconut-milk", [MON, 150], [FRI, 150]), tins);
  assert.deepEqual(late.left, [{ date: FRI, qty: 150, use: "Made-up dish" }]);
  assert.equal(late.over, 0);
});

test("a pack that keeps 3 days once opened, first used Monday and next needed Friday, needs another pack and wastes the first's rest", () => {
  const uses = (...at: [string, number][]) => at.map(([date, qty]) => ({ date, qty, use: "x" }));
  assert.deepEqual(openedPacks(DIP, uses([MON, 50], [THU, 50]), 200), { packs: 1, wasted: 0, rest: 100 });
  assert.deepEqual(openedPacks(DIP, uses([MON, 50], [FRI, 50]), 200), { packs: 2, wasted: 150, rest: 150 });
  // The list buys for it the same way, in one shop or across a fresh week's shops.
  const list = (n: Need) => buildList([n], [], [], NO_RULES, "2026-11-15")[0].packs;
  assert.equal(list(need("coconut-milk", [MON, 150], [WED, 150])), 1);
  assert.equal(list(need("coconut-milk", [MON, 150], [FRI, 150])), 2);
  const trips = splitTrips(
    [need("double-cream", [MON, 100], [FRI, 100])],
    [
      { id: "sun", date: "2026-11-15" },
      { id: "thu", date: THU },
    ],
    [],
    [],
  ).trips;
  assert.deepEqual(
    trips.map((t) => t.needs.map((n) => n.qty)),
    [[100], [100]],
  );
});

test("of a long-life item left over, only the opened pack's rest is waste", () => {
  const tin: ComboItem = { key: "made-up-tin", perPack: 400, pence: 100, have: 0, perishable: true, openedOnly: true };
  assert.deepEqual(itemCost(tin, 150), { pence: 100, waste: 62.5, buy: true });
  // Two sealed tins left from the kitchen are not waste.
  assert.equal(itemCost({ ...tin, have: 800 }, 0).waste, 0);
  assert.equal(itemCost({ ...tin, have: 800 }, 100).waste, 75);
});

test("the week's cost charges an opened tin's rest that goes off before its next use", () => {
  const profile = { ...DEFAULT_PROFILE, setUp: true };
  const start = "2026-11-15";
  const k: Kitchen = {
    stock: [],
    products: [],
    batches: [],
    kcal: 2900,
    routine: plannerRoutine(profile),
    rules: profile.food,
  };
  const plan = suggestWeek(profile, start, [], {}, {}, start, "batch", k);
  // A dish with 100 ml of coconut milk, cooked twice.
  const twice = (a: string, b: string) => ({
    ...plan,
    cooks: [a, b].map((date, i): Cook => ({
      id: `c${i}`,
      recipe: "katsu-curry",
      date,
      start: 1080,
      portions: 1,
      scale: 1,
    })),
  });
  const close = weekCost(twice(MON, TUE), k);
  const apart = weekCost(twice(MON, FRI), k);
  assert.ok(apart.pence > close.pence, "Friday's cook needs a tin of its own");
  assert.ok(apart.waste > close.waste, "Monday's open tin goes off before Friday");
});
