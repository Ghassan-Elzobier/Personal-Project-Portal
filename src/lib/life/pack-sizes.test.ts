import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_RULES, type FoodRules } from "./allergens.ts";
import { itemCost, type ComboItem } from "./combo.ts";
import { cheapestMix, type PackSize } from "./pack-sizes.ts";
import { boughtQty, buildList, delivery, type Need, type Product } from "./shopping.ts";

// Sainsbury's sells many foods in more than one size, and the week's list buys the
// size, or mix of sizes, that costs least once what goes off is counted. Food that
// freezes raw goes in the freezer on its last good day, so its rest costs nothing.
// Made-up products and prices: this repository is public.

const DAY = "2027-03-01";
const need = (item: string, qty: number): Need => ({
  item,
  qty,
  firstUse: DAY,
  uses: ["Example dish"],
  at: [{ date: DAY, qty, use: "Example dish" }],
});
const product = (item: string, packQty: number, pence: number | null, checked: Product["checked"] = []): Product => ({
  item,
  url: `https://www.sainsburys.co.uk/gol-ui/product/example-${item}-${packQty}`,
  name: `Example ${item} ${packQty}`,
  packQty,
  packUnit: item === "pork-sausages" ? "each" : "g",
  pence,
  checked,
});
const lineFor = (n: Need, products: Product[], rules: FoodRules = NO_RULES) =>
  buildList([n], [], products, rules, DAY)[0];
/** What a leftover is worth when nothing of it keeps: its share of what was paid. */
const goesOff = (left: number, m: { qty: number; pence: number }) => (left * m.pence) / m.qty;
const keeps = () => 0;

// ------------------------------------------------------------------ the choice

test("needing 800 g, one 900 g pack beats two 600 g packs when it costs less, waste included", () => {
  const sizes: PackSize[] = [
    { perPack: 900, pence: 420 },
    { perPack: 600, pence: 300 },
  ];
  const mix = cheapestMix(sizes, 800, goesOff);
  assert.deepEqual(mix.counts, [1, 0]);
  assert.equal(mix.pence, 420);
  assert.ok(Math.abs(mix.waste - (100 * 420) / 900) < 1e-9, "100 g of the big pack goes off");
});

test("two small packs win when the big one costs more even with the waste counted", () => {
  const sizes: PackSize[] = [
    { perPack: 900, pence: 600 },
    { perPack: 600, pence: 200 },
  ];
  assert.deepEqual(cheapestMix(sizes, 800, goesOff).counts, [0, 2]);
});

test("a mix of sizes when it leaves least: 1.5 kg from a 1 kg and a 600 g pack", () => {
  const sizes: PackSize[] = [
    { perPack: 1000, pence: 500 },
    { perPack: 600, pence: 350 },
  ];
  const mix = cheapestMix(sizes, 1500, goesOff);
  assert.deepEqual(mix.counts, [1, 1]);
  assert.equal(mix.qty, 1600);
  assert.equal(mix.packs, 2);
});

test("one size buys as the list always has: a pack that falls 2% short still does", () => {
  const one: PackSize[] = [{ perPack: 100, pence: 100 }];
  assert.deepEqual(cheapestMix(one, 101, goesOff).counts, [1]);
  assert.deepEqual(cheapestMix(one, 150, goesOff).counts, [2]);
  assert.deepEqual(cheapestMix(one, 0, goesOff).counts, [0], "nothing short, nothing bought");
});

test("a rest that keeps (frozen on its last good day) costs nothing, so the big pack's lower price per kilo wins", () => {
  // Cooked ham is £10.00/kg in small packs and £4.98/kg in big ones.
  const sizes: PackSize[] = [
    { perPack: 400, pence: 199 },
    { perPack: 115, pence: 115 },
  ];
  assert.deepEqual(cheapestMix(sizes, 200, keeps).counts, [1, 0], "kept: one 400 g pack, the rest frozen");
  assert.deepEqual(cheapestMix(sizes, 200, goesOff).counts, [0, 2], "gone off: two small packs waste less");
});

test("one size only, when asked: never a pack of each", () => {
  const sizes: PackSize[] = [
    { perPack: 700, pence: 80 },
    { perPack: 500, pence: 65 },
  ];
  const mixed = cheapestMix(sizes, 1200, goesOff);
  assert.deepEqual(mixed.counts, [1, 1]);
  const single = cheapestMix(sizes, 1200, goesOff, true);
  assert.equal(single.counts.filter((c) => c > 0).length, 1);
});

test("the same inputs choose the same packs, and ties go to the one that leaves less", () => {
  const sizes: PackSize[] = [
    { perPack: 900, pence: 450 },
    { perPack: 600, pence: 300 },
  ];
  // 1.2 kg: two 600 g packs (£6, nothing left) or one 900 g and one 600 g (£7.50).
  assert.deepEqual(cheapestMix(sizes, 1200, keeps).counts, [0, 2]);
  assert.deepEqual(cheapestMix(sizes, 1200, keeps), cheapestMix(sizes, 1200, keeps));
});

// ------------------------------------------------------------------ the list

test("the list buys one 900 g pack of pork shoulder for 800 g rather than two 600 g packs", () => {
  const line = lineFor(need("pork-shoulder", 800), [
    product("pork-shoulder", 600, 400),
    product("pork-shoulder", 900, 560),
  ]);
  assert.equal(line.buys.length, 1);
  assert.equal(line.packs, 1);
  assert.equal(line.packQty, 900);
  assert.equal(line.product?.packQty, 900);
  assert.equal(line.pence, 560);
  assert.equal(line.spare, 100);
  assert.equal(line.priced, "yours");
});

test("pork freezes, so its rest costs nothing: two 600 g packs when they cost less than the 900 g one", () => {
  const line = lineFor(need("pork-shoulder", 800), [
    product("pork-shoulder", 600, 400),
    product("pork-shoulder", 900, 850),
  ]);
  assert.equal(line.packQty, 600);
  assert.equal(line.packs, 2);
  assert.equal(line.pence, 800);
});

test("spinach doesn't freeze, so what would go off counts: the big bag that leaves less for less", () => {
  // 300 g: two 240 g bags (£2.80, 180 g to go off) or one 480 g bag (£2.00, 180 g to go off).
  const line = lineFor(need("spinach", 300), [product("spinach", 240, 140), product("spinach", 480, 200)]);
  assert.equal(line.packQty, 480);
  assert.equal(line.pence, 200);
});

test("a mix of sizes: every pack is on the line, in its price, its spare and what lands in the kitchen", () => {
  const line = lineFor(need("chicken-thigh", 1500), [
    product("chicken-thigh", 1000, 500),
    product("chicken-thigh", 600, 350),
  ]);
  assert.deepEqual(
    line.buys.map((b) => [b.packQty, b.packs, b.pence]),
    [
      [1000, 1, 500],
      [600, 1, 350],
    ],
  );
  assert.equal(line.packs, 2);
  assert.equal(line.pence, 850);
  assert.equal(line.spare, 100);
  assert.equal(boughtQty(line), 1600);
  assert.equal(delivery([line], ["chicken-thigh"], DAY)[0].add, 1600);
  assert.ok(line.buys.every((b) => b.link.startsWith("https://www.sainsburys.co.uk/gol-ui/product/")));
});

test("each product bought goes through the label check: a size you haven't read the label of is flagged", () => {
  const rules: FoodRules = { ...NO_RULES, rules: [{ tag: "sulphite", level: "avoid" }] };
  const products = [product("pork-sausages", 8, 350, ["sulphite"]), product("pork-sausages", 6, 275)];
  const eight = lineFor(need("pork-sausages", 8), products, rules);
  assert.deepEqual(
    eight.buys.map((b) => b.packQty),
    [8],
    "8 sausages: one pack of eight, none left",
  );
  assert.deepEqual(eight.checks, [], "and its label was read");
  const fourteen = lineFor(need("pork-sausages", 14), products, rules);
  assert.deepEqual(fourteen.buys.map((b) => b.packQty).sort(), [6, 8], "14: an eight and a six");
  assert.deepEqual(fourteen.checks, ["sulphite"], "the six's label is still to read");
});

test("a size with no price saved is left out while another has one", () => {
  const line = lineFor(need("pork-shoulder", 800), [
    product("pork-shoulder", 600, 400),
    product("pork-shoulder", 900, null),
  ]);
  assert.equal(line.packQty, 600);
  assert.equal(line.priced, "yours");
});

test("food whose opened rest goes off buys one size: passata in 700 g jars, never a jar of each", () => {
  const line = lineFor(need("passata", 1200), [product("passata", 500, 65), product("passata", 700, 80)]);
  assert.equal(line.buys.length, 1);
  assert.equal(line.packQty, 700);
  assert.equal(line.packs, 2);
});

test("one product saved buys as it always has", () => {
  const line = lineFor(need("chicken-thigh", 900), [product("chicken-thigh", 500, 400)]);
  assert.equal(line.packs, 2);
  assert.equal(line.pence, 800);
  assert.equal(line.buys.length, 1);
});

// ------------------------------------------------------------------ the planner

const comboItem = (o: Partial<ComboItem>): ComboItem => ({
  key: "example",
  perPack: 900,
  pence: 420,
  have: 0,
  perishable: true,
  ...o,
});

test("the planner buys the sizes the list would, and counts what goes off at what they cost", () => {
  const sizes = [
    { perPack: 900, pence: 420 },
    { perPack: 600, pence: 300 },
  ];
  const c = itemCost(comboItem({ sizes }), 800);
  assert.equal(c.pence, 420, "one 900 g pack");
  assert.ok(Math.abs(c.waste - (100 * 420) / 900) < 1e-9);
  assert.equal(itemCost(comboItem({ sizes }), 1500).pence, 720, "a 900 g and a 600 g pack");
});

test("for food that freezes, the planner picks the packs the list does: cheapest, as its rest keeps", () => {
  const sizes = [
    { perPack: 900, pence: 850 },
    { perPack: 600, pence: 400 },
  ];
  assert.equal(itemCost(comboItem({ sizes, freezes: true }), 800).pence, 800, "two 600 g packs, as the list buys");
  assert.equal(itemCost(comboItem({ sizes }), 800).pence, 850, "without freezing, the pack that leaves less");
});
