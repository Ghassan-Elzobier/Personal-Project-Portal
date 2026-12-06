import { test } from "node:test";
import assert from "node:assert/strict";
import { INGREDIENTS } from "./ingredients.ts";
import { DEFAULT_PROFILE } from "./profile.ts";
import type { Cook, WeekPlan } from "./planner.ts";
import { cupboardRows, inStock, kitchenRead } from "./kitchen-read.ts";
import { amount, listTotal, money, type StockRow } from "./shopping.ts";
import { buildState, deliveryList, remainingNeeds, weekView, type LifeRaw } from "./state.ts";

// Claude's get_kitchen reads the kitchen the way the Kitchen page shows it: the
// same delivery list, the Cupboard tab's "In stock" rows, and for each of those how
// much the cooks and meals still to come use, so spare food reads as spare.
//
// A made-up owner whose meal week starts on Sunday: this one is Sunday 15th to
// Saturday 21st, today is Monday 16th, and a batch cook is still to come.

const profile = { ...DEFAULT_PROFILE, body: { sex: "male", birthYear: 1990, heightCm: 175 } };
const TODAY = "2026-11-16";
const BASE = "https://portal.example.test";
const cook: Cook = {
  id: "2026-11-18-chicken-parm",
  recipe: "chicken-parm",
  date: "2026-11-18",
  start: 1080,
  portions: 4,
  scale: 1,
};
const week = (start: string, cooks: Cook[]): WeekPlan => ({
  start,
  cooks,
  breakfast: "bagel-ham",
  shake: "raspberry-shake",
  fresh: [],
  out: [],
  mode: "batch",
  createdOn: "2026-11-14",
});
const row = (item: string, qty: number, goodUntil: string | null = null, status: StockRow["status"] = null) => ({
  item,
  qty,
  status,
  goodUntil,
});
const state = (stock: StockRow[], plans: WeekPlan[] = [week("2026-11-15", [cook])]) =>
  buildState(
    {
      profile,
      weights: [],
      plans: plans.map((data) => ({ start: data.start, data })),
      meals: [],
      batches: [],
      ratings: [],
      lastHad: {},
      stock,
      products: [],
      sessions: [],
      sets: [],
    } satisfies LifeRaw,
    TODAY,
  );

/** A fresh ingredient nothing in the made-up week uses. */
function unused(): string {
  const used = new Set(remainingNeeds(state([]), weekView(state([]), "this")).map((n) => n.item));
  const spare = [...INGREDIENTS.values()].find((i) => !i.staple && !used.has(i.key));
  assert.ok(spare, "some ingredient goes unused");
  return spare.key;
}

test("the shop is the Kitchen page's delivery list: the items with something to buy, and its total", () => {
  const s = state([]);
  const read = kitchenRead(s, "this", BASE);
  const list = deliveryList(s, weekView(s, "this"))!;
  const shop = read.shop as { day: string; total: string; aisles: { items: { name: string }[] }[] };
  const names = shop.aisles.flatMap((a) => a.items.map((i) => i.name));
  assert.ok(names.length > 0);
  assert.deepEqual(
    names.sort(),
    list.lines
      .filter((l) => l.packs > 0)
      .map((l) => l.item.name)
      .sort(),
  );
  assert.equal(shop.total, money(listTotal(list.lines).pence));
  assert.equal(shop.day, list.day);
  assert.equal(read.page, `${BASE}/life/kitchen`);
});

test("with no plan for the week asked for, the shop says to plan it on Meals first", () => {
  const read = kitchenRead(state([], []), "next", BASE);
  assert.deepEqual(read.shop, {
    message: "Next meal week has no plan yet. Plan it on Meals first, and the shopping list builds itself.",
    page: `${BASE}/life?week=next`,
  });
});

test("the cupboard is the In stock view, with what is still to come and what is spare", () => {
  const spare = unused();
  const s = state([
    row("chicken-breast", 300, "2026-11-17"),
    row(spare, 2, "2026-11-30"),
    row("mozzarella", 0),
    row("olive-oil", 200, null, "low"),
  ]);
  const read = kitchenRead(s, "this", BASE);
  const cupboard = read.cupboard;

  // The same rows, amounts and dates as the Cupboard tab's In stock view.
  assert.deepEqual(
    cupboard.in_stock.map((r) => [r.name, r.amount, r.good_until]),
    inStock(cupboardRows(s)).map((r) => [r.name, r.amount, r.goodUntil]),
  );
  assert.equal(cupboard.in_stock.length, 2, "nothing left of one, and staples, are not in stock");

  const chicken = cupboard.in_stock.find((r) => r.name === INGREDIENTS.get("chicken-breast")!.name)!;
  const needed = remainingNeeds(s, weekView(s, "this"))
    .filter((n) => n.item === "chicken-breast")
    .reduce((t, n) => t + n.qty, 0);
  assert.equal(chicken.amount, "300 g");
  assert.equal(chicken.good_until, "2026-11-17");
  assert.equal(chicken.use_soon, true);
  assert.deepEqual(chicken.still_to_use, {
    this_week: amount(INGREDIENTS.get("chicken-breast")!, needed),
    next_week: "not planned",
  });
  assert.equal(chicken.spare, false);

  // Nothing still to come uses it: nothing needed, so it reads as spare.
  const other = cupboard.in_stock.find((r) => r.name === INGREDIENTS.get(spare)!.name)!;
  assert.deepEqual(other.still_to_use, { this_week: null, next_week: "not planned" });
  assert.equal(other.spare, true);

  // A staple comes back only as in, low or out.
  assert.deepEqual(cupboard.staples, [{ name: "Olive oil", status: "low" }]);
  assert.deepEqual(read.use_soon, [{ name: chicken.name, good_until: "2026-11-17" }]);
});

test("food past its date says so and is listed as past its date", () => {
  const s = state([row("chicken-breast", 300, "2026-11-14")]);
  const read = kitchenRead(s, "this", BASE);
  assert.equal(read.cupboard.in_stock[0].past_date, true);
  assert.deepEqual(
    read.past_date.map((x) => x.name),
    ["Chicken breast fillets"],
  );
});

test("next week's use counts once next week is planned", () => {
  const nextCook: Cook = { ...cook, id: "2026-11-25-chicken-parm", date: "2026-11-25" };
  const s = state(
    [row("chicken-breast", 300, "2026-11-30")],
    [week("2026-11-15", [cook]), week("2026-11-22", [nextCook])],
  );
  const chicken = kitchenRead(s, "this", BASE).cupboard.in_stock[0];
  assert.notEqual(chicken.still_to_use.next_week, null);
  assert.notEqual(chicken.still_to_use.next_week, "not planned");
});
