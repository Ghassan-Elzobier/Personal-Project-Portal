import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_RULES } from "./allergens.ts";
import { itemCost, type ComboItem } from "./combo.ts";
import { INGREDIENTS } from "./ingredients.ts";
import { DEFAULT_PROFILE } from "./profile.ts";
import type { Cook, WeekPlan } from "./planner.ts";
import { recipe } from "./recipes.ts";
import {
  buildList,
  freezeChanges,
  freezeDue,
  freezeText,
  fromFreezer,
  fromKitchen,
  isFrozen,
  splitTrips,
  withPacks,
  type Need,
  type Pack,
  type StockRow,
} from "./shopping.ts";
import { buildState, freezeToday, routineFor, type LifeRaw } from "./state.ts";
import { spareToUse } from "./suggest.ts";

// Spare part-packs go in the freezer on their last good day, and the plan uses them
// from there. A made-up kitchen: today is Monday 16 November 2026, in a meal week
// from Sunday 15th to Saturday 21st.

const TODAY = "2026-11-16";
const row = (item: string, packs: Pack[]): StockRow =>
  withPacks({ item, qty: 0, status: null, goodUntil: null, packs: [] }, packs);
const need = (item: string, ...at: [string, number][]): Need => ({
  item,
  qty: at.reduce((t, [, q]) => t + q, 0),
  firstUse: at.map(([d]) => d).sort()[0],
  uses: ["Made-up dish"],
  at: at.map(([date, qty]) => ({ date, qty, use: "Made-up dish" })),
});

test("every fresh ingredient says whether it freezes raw, and food whose label says not to never does", () => {
  for (const i of INGREDIENTS.values())
    if (i.keeps !== undefined) assert.equal(typeof i.freezes, "boolean", `'${i.key}' says whether it freezes`);
  for (const key of ["double-cream", "cream-cheese", "greek-yoghurt", "egg"])
    assert.equal(INGREDIENTS.get(key)?.freezes, false, `'${key}'`);
  for (const key of ["pork-mince", "chicken-thigh", "white-bread", "ham", "milk"])
    assert.equal(INGREDIENTS.get(key)?.freezes, true, `'${key}'`);
});

test("a part-pack on its last good day that no cook uses by then is to be frozen", () => {
  const mince = row("pork-mince", [{ qty: 500, goodUntil: TODAY }]);
  // Nothing uses it today: all 500 g goes in the freezer.
  assert.deepEqual(freezeDue([mince], [], TODAY), [{ item: "pork-mince", qty: 500, goodUntil: TODAY }]);
  // Tonight's dinner takes 200 g: the 300 g left goes in, even with a cook for it on Thursday.
  const due = freezeDue([mince], [need("pork-mince", [TODAY, 200], ["2026-11-19", 300])], TODAY);
  assert.deepEqual(due, [{ item: "pork-mince", qty: 300, goodUntil: TODAY }]);
  assert.equal(freezeText(due[0]), "Freeze the 300 g of pork mince today");
  // All of it used today, or a pack good until tomorrow: nothing to freeze yet.
  assert.deepEqual(freezeDue([mince], [need("pork-mince", [TODAY, 500])], TODAY), []);
  assert.deepEqual(freezeDue([row("pork-mince", [{ qty: 500, goodUntil: "2026-11-17" }])], [], TODAY), []);
});

test("food whose label says not to freeze it is never asked to", () => {
  const cream = row("double-cream", [{ qty: 200, goodUntil: TODAY }]);
  assert.deepEqual(freezeDue([cream], [], TODAY), []);
  // Nor frozen on arrival when a shop buys it days before its use.
  const line = buildList([need("double-cream", ["2026-11-21", 200])], [], [], NO_RULES, "2026-11-15")[0];
  assert.equal(line.freezeOnArrival, false);
  const meat = buildList([need("pork-mince", ["2026-11-21", 200])], [], [], NO_RULES, "2026-11-15")[0];
  assert.equal(meat.freezeOnArrival, true);
});

test("ticking it moves that amount into the frozen pack, out of the fridge's", () => {
  assert.deepEqual(freezeChanges({ item: "pork-mince", qty: 300, goodUntil: TODAY }), [
    { item: "pork-mince", qty: -300, good_until: TODAY },
    { item: "pork-mince", qty: 300, good_until: null },
  ]);
  assert.equal(isFrozen("pork-mince", { goodUntil: null }), true);
  assert.equal(isFrozen("pork-mince", { goodUntil: TODAY }), false);
  // Long-life food kept with no date is not frozen.
  assert.equal(isFrozen("basmati", { goodUntil: null }), false);
});

test("a later cook uses frozen stock for free, after the fresh packs, with a defrost the evening before", () => {
  const mince = row("pork-mince", [
    { qty: 300, goodUntil: null },
    { qty: 500, goodUntil: "2026-11-18" },
  ]);
  const n = need("pork-mince", ["2026-11-17", 400], ["2026-11-20", 300]);
  const used = fromKitchen(n, mince);
  assert.equal(used.have, 700);
  assert.deepEqual(used.left, []);
  // Tuesday's 400 g comes from the fresh pack; Friday's 300 g from the freezer.
  assert.deepEqual(
    used.frozen.map((u) => [u.date, u.qty]),
    [["2026-11-20", 300]],
  );
  assert.deepEqual(fromFreezer([mince], [n]), [
    { item: "pork-mince", date: "2026-11-20", qty: 300, uses: ["Made-up dish"] },
  ]);
  const line = buildList([n], [mince], [], NO_RULES, TODAY)[0];
  assert.equal(line.packs, 0);
  assert.equal(line.pence, 0);
});

test("the planner never charges frozen stock as waste", () => {
  const it: ComboItem = { key: "pork-mince", perPack: 500, pence: 300, have: 300, perishable: true };
  assert.ok(itemCost(it, 0).waste > 0, "left in the fridge, it goes off");
  assert.equal(itemCost({ ...it, frozen: 300 }, 0).waste, 0, "in the freezer, it keeps");
  // Fresh food is used before frozen: 100 g used leaves 200 g, all of it frozen.
  assert.equal(itemCost({ ...it, have: 400, frozen: 200 }, 100).waste, (100 / 500) * 300);
});

test("frozen part-packs earn the 'uses the X you have' bonus whatever their aisle", () => {
  const spare = spareToUse([
    row("white-bread", [{ qty: 400, goodUntil: null }]),
    row("milk", [{ qty: 500, goodUntil: "2026-11-20" }]),
    row("pork-mince", [{ qty: 200, goodUntil: "2026-11-17" }]),
    row("basmati", [{ qty: 500, goodUntil: null }]),
  ]);
  assert.deepEqual(spare, { "white-bread": 400, "pork-mince": 200 });
});

test("in a fresh week with two shops, bread from the first shop frozen in portions covers the later days", () => {
  const trips = [
    { id: "sun", date: "2026-11-15", start: 600 },
    { id: "wed", date: "2026-11-18", start: 600 },
  ];
  // 100 g of bread a day, Monday to Saturday: one 800 g loaf, which keeps 5 days.
  const days = ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21"];
  const bread = need("white-bread", ...days.map((d): [string, number] => [d, 100]));
  const planned = splitTrips([bread], trips, [], []);
  assert.equal(planned.trips[0].needs.find((n) => n.item === "white-bread")?.qty, 600);
  assert.equal(
    planned.trips[1].needs.find((n) => n.item === "white-bread"),
    undefined,
  );
  // Once the first shop is in (good until Friday), Wednesday's shop doesn't buy another.
  const loaf = row("white-bread", [{ qty: 700, goodUntil: "2026-11-20" }]);
  const later = need("white-bread", ...days.slice(1).map((d): [string, number] => [d, 100]));
  assert.deepEqual(splitTrips([later], [trips[1]], [loaf], []).covered, ["white-bread"]);
  // Cream follows its label: what is wanted after it goes off is bought again.
  const cream = row("double-cream", [{ qty: 300, goodUntil: "2026-11-20" }]);
  const sauce = need("double-cream", ["2026-11-17", 100], ["2026-11-21", 100]);
  const r = splitTrips([sauce], [trips[1]], [cream], []);
  assert.equal(r.trips[0].needs.find((n) => n.item === "double-cream")?.qty, 100);
});

// The made-up owner's week, for Today.
const profile = { ...DEFAULT_PROFILE, body: { sex: "male" as const, birthYear: 1990, heightCm: 175 } };
const cook: Cook = {
  id: "2026-11-18-chicken-parm",
  recipe: "chicken-parm",
  date: "2026-11-18",
  start: 1080,
  portions: 4,
  scale: 1,
};
const plan: WeekPlan = {
  start: "2026-11-15",
  cooks: [cook],
  breakfast: "bagel-ham",
  shake: "raspberry-shake",
  fresh: [],
  out: [],
  mode: "batch",
  createdOn: "2026-11-14",
};
const stateWith = (stock: StockRow[], today = TODAY) =>
  buildState(
    {
      profile,
      weights: [],
      plans: [{ start: plan.start, data: plan }],
      meals: [],
      batches: [],
      ratings: [],
      lastHad: {},
      stock,
      products: [],
      sessions: [],
      sets: [],
    } satisfies LifeRaw,
    today,
  );

test("Today says what to freeze on its last good day, with the tick's amount", () => {
  const s = stateWith([row("pork-mince", [{ qty: 300, goodUntil: TODAY }])]);
  assert.deepEqual(freezeToday(s), [{ item: "pork-mince", qty: 300, goodUntil: TODAY }]);
  const item = routineFor(s, TODAY).find((i) => i.kind === "freeze");
  assert.equal(item?.detail, "Freeze the 300 g of pork mince today.");
  assert.deepEqual(item?.freeze, { item: "pork-mince", qty: 300, goodUntil: TODAY });
  // Once it is frozen, there is nothing left to freeze.
  const after = stateWith([row("pork-mince", [{ qty: 300, goodUntil: null }])]);
  assert.deepEqual(freezeToday(after), []);
});

test("a cook that uses frozen stock gets a defrost reminder the evening before", () => {
  const r = recipe(cook.recipe)!;
  const key = r.lines
    .map((l) => l.item)
    .find((k) => INGREDIENTS.get(k)?.freezes && INGREDIENTS.get(k)?.aisle === "Meat & fish")!;
  assert.ok(key, "the made-up cook uses meat that freezes");
  const ing = INGREDIENTS.get(key)!;
  const s = stateWith([row(key, [{ qty: 5000, goodUntil: null }])]);
  const defrost = routineFor(s, "2026-11-17").filter(
    (i) => i.kind === "defrost" && i.detail.includes(ing.name.toLowerCase()),
  );
  assert.equal(defrost.length, 1);
  assert.match(defrost[0].detail, new RegExp(`from the freezer to the fridge tonight, for tomorrow's ${r.name}\\.$`));
  assert.equal(defrost[0].time, 21 * 60);
  // In the fridge instead, nothing to defrost.
  const fresh = stateWith([row(key, [{ qty: 5000, goodUntil: "2026-11-19" }])]);
  assert.equal(
    routineFor(fresh, "2026-11-17").filter((i) => i.kind === "defrost" && i.detail.includes(ing.name.toLowerCase()))
      .length,
    0,
  );
});
