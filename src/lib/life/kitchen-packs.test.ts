import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_RULES } from "./allergens.ts";
import { afterTaking, takenFromStock } from "./cooked.ts";
import { weekCost, type Kitchen } from "./combo.ts";
import { INGREDIENTS } from "./ingredients.ts";
import { cupboardRows, inStock, kitchenRead } from "./kitchen-read.ts";
import { DEFAULT_PROFILE, plannerRoutine, type LifeProfile } from "./profile.ts";
import { sizeCooks } from "./planner.ts";
import { recipe } from "./recipes.ts";
import {
  buildList,
  fromKitchen,
  goodStock,
  kitchenAfter,
  landShop,
  leftChanges,
  packsOf,
  pastItsDate,
  putBackFood,
  soonToUse,
  spareUntil,
  undoShop,
  withPacks,
  type Need,
  type StockRow,
} from "./shopping.ts";
import { buildState, type LifeRaw } from "./state.ts";
import { suggestWeek } from "./suggest.ts";

// Every pack in the kitchen keeps its own good-until date. What is left of an old
// pack sits beside a new one rather than taking its date; cooks and meals use the
// pack that goes off first; a pack past its date stops counting for the list, the
// plan and the planner's waste, and the Cupboard and get_kitchen say so. Made-up
// kitchen: today is Monday 16 November 2026.

const TODAY = "2026-11-16";
const TUE = "2026-11-17";
const FRI = "2026-11-20";
const ITEM = "chicken-thigh";
/** 200 g left of an old pack, good until Tuesday, and a new 500 g pack good until Friday. */
const twoPacks: StockRow = withPacks({ item: ITEM, qty: 0, status: null, goodUntil: null, packs: [] }, [
  { qty: 500, goodUntil: FRI },
  { qty: 200, goodUntil: TUE },
]);
const need = (...uses: [string, number][]): Need => ({
  item: ITEM,
  qty: uses.reduce((t, [, q]) => t + q, 0),
  firstUse: uses[0][0],
  uses: ["x"],
  at: uses.map(([date, qty]) => ({ date, qty, use: "x" })),
});

test("two packs stay two: 200 g until Tuesday and 500 g until Friday, not 700 g until Friday", () => {
  assert.deepEqual(packsOf(twoPacks), [
    { qty: 200, goodUntil: TUE },
    { qty: 500, goodUntil: FRI },
  ]);
  assert.equal(twoPacks.qty, 700);
  assert.equal(twoPacks.goodUntil, TUE);
});

test("a cook takes from the pack that goes off first, then the next, naming each", () => {
  assert.deepEqual(takenFromStock([{ item: ITEM, qty: 300 }], [twoPacks], TODAY), [
    { item: ITEM, qty: 200, good_until: TUE },
    { item: ITEM, qty: 100, good_until: FRI },
  ]);
  // On Wednesday the first pack is past its date: it is left where it is.
  assert.deepEqual(takenFromStock([{ item: ITEM, qty: 300 }], [twoPacks], "2026-11-18"), [
    { item: ITEM, qty: 300, good_until: FRI },
  ]);
  // The kitchen after is what the next meal in a run starts from.
  const taken = takenFromStock([{ item: ITEM, qty: 300 }], [twoPacks], TODAY);
  assert.deepEqual(packsOf(afterTaking([twoPacks], taken)[0]), [{ qty: 400, goodUntil: FRI }]);
});

test("the list counts each pack only while it is good on the day of each use", () => {
  // Monday's 100 g comes from Tuesday's pack; Thursday's 300 g only from Friday's.
  const used = fromKitchen(need([TODAY, 100], ["2026-11-19", 300]), twoPacks);
  assert.equal(used.have, 400);
  assert.deepEqual(used.left, []);
  // The 100 g left of Tuesday's pack has gone off by Thursday: only Friday's rest is spare.
  assert.equal(used.over, 200);
  // Wanted on Saturday, after both: nothing counts, and the list buys it all.
  const line = buildList([need(["2026-11-21", 400])], [twoPacks], [], NO_RULES, TODAY)[0];
  assert.equal(line.have, 0);
  assert.ok(line.packs > 0);
});

test("next week starts from what each pack has left, with its own date", () => {
  const next = kitchenAfter([twoPacks], [need([TODAY, 300])])[0];
  assert.deepEqual(packsOf(next), [{ qty: 400, goodUntil: FRI }]);
});

test("a pack past its date stops counting as stock, and is listed as past its date", () => {
  const wed = "2026-11-18";
  assert.equal(goodStock([twoPacks], wed)[0].qty, 500);
  assert.deepEqual(
    pastItsDate([twoPacks], wed).map((r) => [r.item, r.qty, r.goodUntil]),
    [[ITEM, 200, TUE]],
  );
  // Only the pack close to its date is "use soon".
  assert.deepEqual(
    soonToUse([twoPacks], TODAY).map((r) => [r.qty, r.goodUntil]),
    [[200, TUE]],
  );
  // Gone off altogether, a row with no have, low or out is not stock at all.
  assert.deepEqual(goodStock([twoPacks], "2026-11-21"), []);
});

test("a spare left of the kitchen goes off with the pack that holds it", () => {
  const line = buildList([need([TODAY, 300])], [twoPacks], [], NO_RULES, TODAY)[0];
  assert.equal(line.packs, 0);
  assert.equal(line.spare, 400);
  assert.equal(spareUntil(line, twoPacks, TODAY), FRI);
});

// A made-up owner, for the Cupboard and get_kitchen.
const profile: LifeProfile = { ...DEFAULT_PROFILE, body: { sex: "male", birthYear: 1990, heightCm: 175 } };
const state = (stock: StockRow[], today = TODAY) =>
  buildState(
    {
      profile,
      weights: [],
      plans: [],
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

test("the Cupboard shows an item's total, its soonest date and the next, and get_kitchen agrees", () => {
  const s = state([twoPacks]);
  const row = cupboardRows(s).find((r) => r.item === ITEM)!;
  assert.deepEqual(
    [row.amount, row.goodUntil, row.thenUntil, row.pastAmount, row.past],
    ["700 g", TUE, FRI, null, false],
  );
  const read = kitchenRead(s, "this", "https://portal.example.test");
  const item = read.cupboard.in_stock.find((x) => x.name === INGREDIENTS.get(ITEM)!.name)!;
  assert.deepEqual([item.amount, item.good_until, item.then_until], ["700 g", TUE, FRI]);
  assert.deepEqual(
    read.cupboard.in_stock.map((x) => x.name),
    inStock(cupboardRows(s)).map((r) => r.name),
  );
});

test("after the first pack's date the Cupboard shows what is still good and what is past", () => {
  const s = state([twoPacks], "2026-11-18");
  const row = cupboardRows(s).find((r) => r.item === ITEM)!;
  assert.deepEqual(
    [row.amount, row.goodUntil, row.thenUntil, row.pastAmount, row.past],
    ["500 g", FRI, null, "200 g", true],
  );
  const read = kitchenRead(s, "this", "https://portal.example.test");
  const item = read.cupboard.in_stock.find((x) => x.name === INGREDIENTS.get(ITEM)!.name)!;
  assert.deepEqual([item.amount, item.good_until, item.past_amount], ["500 g", FRI, "200 g"]);
  assert.deepEqual(
    read.past_date.map((x) => x.good_until),
    [TUE],
  );
});

test("how much is left, typed in the Cupboard, keeps every pack's date", () => {
  assert.deepEqual(leftChanges(twoPacks, ITEM, 450), [
    { item: ITEM, qty: -200, good_until: TUE },
    { item: ITEM, qty: -50, good_until: FRI },
  ]);
  assert.deepEqual(leftChanges(twoPacks, ITEM, 800), [{ item: ITEM, qty: 100, good_until: FRI }]);
  assert.deepEqual(leftChanges(undefined, ITEM, 300), [{ item: ITEM, qty: 300, good_until: null }]);
});

test("unticking a meal puts its food back on a pack still good, never on the books for ever", () => {
  assert.deepEqual(putBackFood([{ item: ITEM, qty: 100 }], [twoPacks], TODAY), [
    { item: ITEM, qty: 100, good_until: FRI },
  ]);
  // Nothing left of it: food that goes off counts for today only.
  assert.deepEqual(putBackFood([{ item: ITEM, qty: 100 }], [], TODAY), [{ item: ITEM, qty: 100, good_until: TODAY }]);
});

test("the planner's waste counts no part-pack past its date", () => {
  const START = "2026-11-22";
  const kitchen = (stock: StockRow[] = []): Kitchen => ({
    stock,
    products: [],
    batches: [],
    kcal: 2900,
    routine: plannerRoutine(profile),
    rules: profile.food,
  });
  const plan = suggestWeek(profile, START, [], {}, {}, START, "batch", kitchen());
  const sized = { ...plan, cooks: sizeCooks(plan, plannerRoutine(profile), 2900) };
  const used = sized.cooks
    .flatMap((c) => recipe(c.recipe)!.lines.map((l) => l.item))
    .find((key) => {
      const ing = INGREDIENTS.get(key)!;
      return !ing.staple && ing.storage === "fridge" && (ing.keeps ?? 99) < 14;
    })!;
  const pack = (qty: number, goodUntil: string) => ({ qty, goodUntil });
  const packed = (...packs: { qty: number; goodUntil: string }[]) =>
    withPacks({ item: used, qty: 0, status: null, goodUntil: null, packs: [] }, packs);
  // A part-pack gone off before the week costs nothing and wastes nothing.
  assert.deepEqual(weekCost(sized, kitchen([packed(pack(300, "2026-11-20"))])), weekCost(sized, kitchen()));
  // Beside a pack still good, it changes nothing that pack alone would not.
  assert.deepEqual(
    weekCost(sized, kitchen([packed(pack(300, "2026-11-20"), pack(400, "2026-12-31"))])),
    weekCost(sized, kitchen([packed(pack(400, "2026-12-31"))])),
  );
});

test("a shop bins only the pack past its date, and Undo puts it back as it was", () => {
  const wed = "2026-11-18";
  const landed = landShop([{ item: ITEM, add: 1000, status: null, goodUntil: "2026-11-21" }], [twoPacks], wed);
  assert.deepEqual(landed.dropped, [{ item: ITEM, qty: 200, goodUntil: TUE }]);
  assert.deepEqual(landed.add, [
    { item: ITEM, qty: -200, good_until: TUE },
    { item: ITEM, qty: 1000, good_until: "2026-11-21" },
  ]);
  assert.deepEqual(undoShop({ added: [{ item: ITEM, qty: 1000, goodUntil: "2026-11-21" }], dropped: landed.dropped }), [
    { item: ITEM, qty: -1000, good_until: "2026-11-21" },
    { item: ITEM, qty: 200, good_until: TUE },
  ]);
});
