import { test } from "node:test";
import assert from "node:assert/strict";
import { ROUND_MAX, type Kitchen } from "./combo.ts";
import { INGREDIENTS } from "./ingredients.ts";
import { finishMeat } from "./meat-packs.ts";
import { assign, sizeCooks, type Cook, type WeekPlan } from "./planner.ts";
import { DEFAULT_PROFILE, plannerRoutine } from "./profile.ts";
import { recipe, RECIPES } from "./recipes.ts";
import { buildList, cookUse, linesFor, splitTrips, weekNeeds, type Product, type StockRow } from "./shopping.ts";
import { suggestWeek } from "./suggest.ts";

const profile = DEFAULT_PROFILE;
const routine = plannerRoutine(profile);
const KCAL = 3050;
const START = "2026-11-21";
const DAY = "2026-11-27";

const pack = (item: string, packQty: number): Product => ({
  item,
  url: `https://example.test/${item}`,
  name: "Example",
  packQty,
  packUnit: INGREDIENTS.get(item)!.unit,
  pence: 600,
  checked: [],
});
const kitchen = (products: Product[], stock: StockRow[] = []): Kitchen => ({
  stock,
  products,
  batches: [],
  kcal: KCAL,
  routine,
  rules: profile.food,
});
const cookOf = (o: Partial<Cook> = {}): Cook => ({
  id: "a",
  recipe: "tuscan-chicken",
  date: DAY,
  start: 1005,
  portions: 0,
  scale: 1,
  set: 4,
  ...o,
});
const planOf = (cooks: Cook[], o: Partial<WeekPlan> = {}): WeekPlan => {
  const plan: WeekPlan = {
    start: START,
    mode: "fresh",
    cooks,
    trips: [{ id: "t", date: DAY, start: 960 }],
    breakfast: "",
    shake: "",
    fresh: [],
    out: [],
    ...o,
  };
  return { ...plan, cooks: sizeCooks(plan, routine, KCAL) };
};
const qtyOf = (c: Cook, item: string) =>
  cookUse(recipe(c.recipe)!, c.portions, c.scale, c.meat).find((l) => l.item === item)!.qty;
const needed = qtyOf(planOf([cookOf()]).cooks[0], "chicken-thigh");

test("chicken that nearly finishes its pack is planned to use all of it, and only the chicken grows", () => {
  assert.ok(needed > 580 && needed < 640, `the recipe takes ${needed} g`);
  const plan = planOf([cookOf()]);
  const k = kitchen([pack("chicken-thigh", 640)]);
  const c = finishMeat(plan, k).cooks[0];
  assert.equal(qtyOf(c, "chicken-thigh"), 640);
  assert.equal(c.why?.[0], "Extra chicken thigh fillets to finish the pack");
  for (const l of linesFor(recipe(c.recipe)!, c.portions, c.scale))
    if (l.item !== "chicken-thigh" && !INGREDIENTS.get(l.item)!.staple)
      assert.equal(qtyOf(c, l.item), Math.round(l.qty * 10) / 10, l.item);
  // The shopping list asks for the whole pack, and still one of it.
  const line = buildList(weekNeeds({ ...plan, cooks: [c] }, []), [], k.products, k.rules, null).find(
    (l) => l.item.key === "chicken-thigh",
  )!;
  assert.equal(line.packs, 1);
  assert.equal(Math.round(line.need), 640);
  assert.ok(line.spare < 1e-6);
});

test("a pack with a lot left over stays as it is", () => {
  const plan = planOf([cookOf()]);
  assert.deepEqual(finishMeat(plan, kitchen([pack("chicken-thigh", 1000)])), plan);
});

test("a dish already grown to finish a pack grows its meat by 15% at most in all", () => {
  const plan = planOf([cookOf({ round: 1.1 })]);
  const now = qtyOf(plan.cooks[0], "chicken-thigh");
  assert.equal(finishMeat(plan, kitchen([pack("chicken-thigh", now * 1.1)])).cooks[0].meat, undefined);
  assert.ok(finishMeat(plan, kitchen([pack("chicken-thigh", now * 1.03)])).cooks[0].meat);
});

test("two dishes that share a pack share what it would leave", () => {
  const plan = planOf([cookOf({ set: 2 }), cookOf({ id: "b", set: 2, start: 1100 })]);
  const { cooks } = finishMeat(plan, kitchen([pack("chicken-thigh", 640)]));
  for (const c of cooks) assert.ok(Math.abs(qtyOf(c, "chicken-thigh") - 320) < 0.2);
});

test("run again it changes nothing, and it goes when the pack is no longer nearly finished", () => {
  const k = kitchen([pack("chicken-thigh", 640)]);
  const once = finishMeat(planOf([cookOf()]), k);
  assert.deepEqual(finishMeat(once, k), once);
  const c = finishMeat(once, kitchen([pack("chicken-thigh", 1000)])).cooks[0];
  assert.equal(c.meat, undefined);
  assert.equal(c.why, undefined);
});

test("once the pack is home it is still finished, and a cook already done stays as it was", () => {
  const plan = planOf([cookOf()], { trips: [{ id: "t", date: DAY, start: 960, doneOn: DAY }] });
  const home = kitchen(
    [pack("chicken-thigh", 640)],
    [{ item: "chicken-thigh", qty: 640, status: null, goodUntil: "2026-11-29" }],
  );
  const once = finishMeat(plan, home);
  assert.equal(qtyOf(once.cooks[0], "chicken-thigh"), 640);
  assert.deepEqual(finishMeat(once, kitchen([]), new Set(["a"])), once);
});

test("weeks the planner makes leave no nearly finished pack of meat to its cooks", () => {
  const meat = [...INGREDIENTS.values()].filter((i) => i.aisle === "Meat & fish" && i.unit === "g");
  let grew = 0;
  for (const mode of ["fresh", "batch"] as const)
    for (let seed = 0; seed < 4; seed++) {
      const products = meat.map((i, n) => pack(i.key, [640, 500, 400, 720][(n + seed) % 4]));
      const k = kitchen(products);
      const ratings = RECIPES.filter((_, i) => i % 4 === seed).map((r) => ({ recipe: r.key, stars: 5 }));
      const made = suggestWeek(profile, START, ratings, {}, {}, START, mode, k);
      const plan = finishMeat({ ...made, cooks: sizeCooks(made, routine, KCAL) }, k);
      grew += plan.cooks.filter((c) => c.meat).length;
      const names = new Set(plan.cooks.map((c) => recipe(c.recipe)!.name));
      const needs = weekNeeds(plan, assign(plan, routine, [], KCAL));
      const lists =
        mode === "fresh"
          ? splitTrips(needs, plan.trips!, [], products).trips.map((t) =>
              buildList(t.needs, [], products, k.rules, t.date),
            )
          : [buildList(needs, [], products, k.rules, null)];
      for (const l of lists.flat()) {
        if (l.item.aisle !== "Meat & fish" || !l.uses.every((u) => names.has(u))) continue;
        const near = l.spare > 1 && 1 + l.spare / l.need <= ROUND_MAX;
        const capped = plan.cooks.some((c) => (c.round ?? 1) > 1 && l.uses.includes(recipe(c.recipe)!.name));
        assert.ok(!near || capped, `${mode} ${l.item.key}: ${l.spare} left of ${l.need}`);
      }
    }
  assert.ok(grew > 0, "some week had a pack to finish");
});
