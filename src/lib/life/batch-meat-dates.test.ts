import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_RULES } from "./allergens.ts";
import {
  itemCost,
  searchWeeks,
  weekCost,
  type ComboDish,
  type ComboItem,
  type ComboProblem,
  type Kitchen,
} from "./combo.ts";
import { sizeCooks } from "./planner.ts";
import { DEFAULT_PROFILE, plannerRoutine, type LifeProfile } from "./profile.ts";
import { buildList, delivery, frozenOnArrival, landShop, partToFreeze, undoOf, type Need } from "./shopping.ts";
import { suggestWeek } from "./suggest.ts";

// A batch week's one delivery feeds cooks days apart. Meat shared by an early and a
// later cook used to pass its date before the later one (#319): now the shop freezes
// the later cook's share on arrival, and food that can't be frozen for a late use is
// costed as going off, so the planner moves it to an earlier cook. Made-up weeks.

/** Delivered on Saturday 14 November 2026. */
const DELIVERED = "2026-11-14";

const need = (item: string, ...uses: [string, number][]): Need => ({
  item,
  qty: uses.reduce((t, [, q]) => t + q, 0),
  firstUse: uses[0][0],
  uses: uses.map(([d]) => `cook ${d}`),
  at: uses.map(([date, qty]) => ({ date, qty, use: `cook ${date}` })),
});

test("mince for Sunday's and Wednesday's cooks: Wednesday's share is frozen when it arrives", () => {
  // Mince keeps 2 days from a Saturday delivery: Sunday is fine, Wednesday is not.
  const [line] = buildList([need("beef-mince", ["2026-11-15", 300], ["2026-11-18", 200])], [], [], NO_RULES, DELIVERED);
  assert.equal(line.freezeOnArrival, false, "Sunday's share stays in the fridge");
  assert.deepEqual(line.freezePart, { qty: 200, for: "2026-11-18" });

  // It lands as two packs: the fridge part with its use-by, the frozen part with none.
  const changes = delivery([line], ["beef-mince"], DELIVERED);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].frozen, 200);
  const added = landShop(changes, [], DELIVERED).add.filter((c) => c.qty !== undefined);
  assert.deepEqual(
    added.map((c) => c.good_until),
    ["2026-11-16", null],
  );
  assert.equal(
    added.reduce((t, c) => t + (c.qty ?? 0), 0),
    changes[0].add,
    "nothing is lost between the two",
  );
  assert.equal(added[1].qty, 200);

  // The evening before Wednesday says to move it to the fridge, and Undo takes both packs back.
  assert.deepEqual(frozenOnArrival([line], ["beef-mince"]), [{ item: "beef-mince", for: "2026-11-18" }]);
  assert.deepEqual(
    undoOf(changes, []).added.map((a) => a.goodUntil),
    ["2026-11-16", null],
  );
});

test("food used within its life from the delivery is not frozen, and food used only later is frozen whole", () => {
  const [inLife] = buildList(
    [need("beef-mince", ["2026-11-15", 300], ["2026-11-16", 200])],
    [],
    [],
    NO_RULES,
    DELIVERED,
  );
  assert.equal(inLife.freezePart, undefined);
  assert.equal(inLife.freezeOnArrival, false);
  const [later] = buildList([need("beef-mince", ["2026-11-18", 500])], [], [], NO_RULES, DELIVERED);
  assert.equal(later.freezeOnArrival, true);
  assert.equal(later.freezePart, undefined, "the whole line freezes, as before");
  // Food that can't be frozen is never asked to be.
  const [spinach] = buildList([need("spinach", ["2026-11-15", 100], ["2026-11-20", 100])], [], [], NO_RULES, DELIVERED);
  assert.equal(spinach.freezePart, undefined);
});

test("only the late uses count, and a crumb is not worth a freezer bag", () => {
  const uses = [
    { date: "2026-11-15", qty: 300, use: "a" },
    { date: "2026-11-19", qty: 150, use: "b" },
    { date: "2026-11-18", qty: 50, use: "c" },
  ];
  assert.deepEqual(partToFreeze(uses, DELIVERED, 2, 500, 500), { qty: 200, for: "2026-11-18" });
  assert.equal(partToFreeze([{ date: "2026-11-18", qty: 10, use: "c" }], DELIVERED, 2, 500, 500), null);
});

// Made-up food, as in combo.test.ts.
const item = (key: string, o: Partial<ComboItem> = {}): ComboItem => ({
  key,
  perPack: 100,
  pence: 100,
  have: 0,
  perishable: true,
  ...o,
});
const dish = (key: string, uses: [number, number][]): ComboDish => ({
  key,
  score: 0,
  cuisine: `cuisine-${key}`,
  protein: `meat-${key}`,
  explore: false,
  uses: uses.map(([i, qty]) => ({ item: i, qty })),
});

test("food used after it has gone off is waste, at what its packs cost", () => {
  const spoiled = item("greens", { spoils: true });
  assert.deepEqual(itemCost(spoiled, 50), { pence: 0, waste: 50, buy: false });
  assert.deepEqual(itemCost(spoiled, 0), { pence: 0, waste: 0, buy: false });
});

test("the search puts a dish whose fresh food can't last to the late cook into the early one", () => {
  // Greens (made up) can't be frozen and are past their life by the late cook; the
  // late cook's use of them also lands on their spoiled entry. Beef keeps either way.
  const items = [item("greens"), item("beef", { perPack: 200, pence: 200 }), item("greens", { spoils: true })];
  const early = [dish("G", [[0, 100]]), dish("B", [[1, 200]])];
  const late = [
    dish("G", [
      [0, 100],
      [2, 100],
    ]),
    dish("B", [[1, 200]]),
  ];
  const p: ComboProblem = {
    items,
    base: [0, 0, 0],
    places: [
      { session: 0, dishes: early },
      { session: 1, dishes: late },
    ],
    perPound: 1,
    perItem: 0.15,
  };
  const withBoth = searchWeeks(p).cheapest.filter(
    (w) => new Set(w.picks.map((d, i) => p.places[i].dishes[d].key)).size === 2,
  );
  const best = withBoth[0];
  assert.deepEqual(
    best.picks.map((d, i) => p.places[i].dishes[d].key),
    ["G", "B"],
  );
  assert.equal(best.waste, 0);
  const swapped = withBoth.find((w) => p.places[0].dishes[w.picks[0]].key === "B");
  assert.ok(swapped && swapped.waste > 0, "greens for the late cook go off first");
});

// A made-up owner with the default routine, planning a batch week from Sunday 22 November.
const profile: LifeProfile = { ...DEFAULT_PROFILE, body: { sex: "male", birthYear: 1990, heightCm: 175 } };
const START = "2026-11-22";
const kitchen = (deliveryDay?: string): Kitchen => ({
  stock: [],
  products: [],
  batches: [],
  kcal: 2900,
  routine: plannerRoutine(profile),
  rules: profile.food,
  ...(deliveryDay ? { delivery: deliveryDay } : {}),
});

test("a batch week planned with its delivery day never costs less waste than one planned without it", () => {
  const plan = suggestWeek(profile, START, [], {}, {}, START, "batch", kitchen());
  const sized = { ...plan, cooks: sizeCooks(plan, plannerRoutine(profile), 2900) };
  // Delivered the day before the week: whatever can't be frozen for a late cook goes off first.
  const known = weekCost(sized, kitchen("2026-11-21"));
  const unknown = weekCost(sized, kitchen());
  assert.ok(known.waste >= unknown.waste, `${known.waste} against ${unknown.waste}`);
  assert.equal(known.pence, unknown.pence, "the same packs are bought");
  // The planner, told the day, still plans a whole week.
  const planned = suggestWeek(profile, START, [], {}, {}, START, "batch", kitchen("2026-11-21"));
  assert.equal(planned.cooks.length, plan.cooks.length);
});

test("when the kitchen covers the early cook, all that is bought for the late one lands frozen", () => {
  // Sunday's mince is in the fridge already; the shop buys only Wednesday's, a whole 500 g pack.
  const stock = [{ item: "beef-mince", qty: 300, status: null, goodUntil: "2026-11-16" }];
  const [line] = buildList(
    [need("beef-mince", ["2026-11-15", 300], ["2026-11-18", 500])],
    stock as Parameters<typeof buildList>[1],
    [],
    NO_RULES,
    DELIVERED,
  );
  assert.ok(line.freezePart, "Wednesday's share is to be frozen");
  const [change] = delivery([line], ["beef-mince"], DELIVERED);
  assert.equal(change.goodUntil, null, "it lands as a frozen pack, with no use-by");
  assert.equal(change.frozen, undefined);
  assert.deepEqual(frozenOnArrival([line], ["beef-mince"]), [{ item: "beef-mince", for: "2026-11-18" }]);
});
