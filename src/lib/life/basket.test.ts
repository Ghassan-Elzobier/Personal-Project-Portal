import { test } from "node:test";
import assert from "node:assert/strict";
import { aislesToVisit, basketProgress, toggle, type BasketLine } from "./basket.ts";
import { shopGroups } from "./basket.ts";

const lines: BasketLine[] = [
  { item: "chicken-thigh", packs: 1, pence: 695 },
  { item: "onion", packs: 1, pence: 90 },
  { item: "pasta", packs: 2, pence: 260 },
  // Already in the kitchen: not on the list.
  { item: "garlic", packs: 0, pence: 0 },
];

test("the running total counts what is ticked, and what the shop didn't have is off the list", () => {
  assert.deepEqual(basketProgress(lines, [], [], null), { got: 0, of: 3, pence: 0, left: 1045, spare: null });
  assert.deepEqual(basketProgress(lines, ["chicken-thigh"], ["pasta"], 1000), {
    got: 1,
    of: 2,
    pence: 695,
    left: 90,
    spare: 305,
  });
  // Over this shop's budget: spare goes negative.
  assert.equal(basketProgress(lines, ["chicken-thigh", "onion", "pasta"], [], 900).spare, -145);
});

test("only the aisles the list needs, in store order", () => {
  const order = ["Fruit & veg", "Meat & fish", "Dairy", "Pasta, rice & grains"];
  const shop = [
    { item: "chicken-thigh", aisle: "Meat & fish", packs: 1 },
    { item: "pasta", aisle: "Pasta, rice & grains", packs: 1 },
    { item: "milk", aisle: "Dairy", packs: 0 },
    { item: "onion", aisle: "Fruit & veg", packs: 1 },
  ];
  assert.deepEqual(aislesToVisit(shop, order, []), ["Fruit & veg", "Meat & fish", "Pasta, rice & grains"]);
  assert.deepEqual(aislesToVisit(shop, order, ["onion"]), ["Meat & fish", "Pasta, rice & grains"]);
});

test("an item is ticked, not found or open, never two at once", () => {
  let s = { ticked: [] as string[], missing: [] as string[] };
  s = toggle(s, "onion", "got");
  assert.deepEqual(s, { ticked: ["onion"], missing: [] });
  s = toggle(s, "onion", "missing");
  assert.deepEqual(s, { ticked: [], missing: ["onion"] });
  s = toggle(s, "onion", "open");
  assert.deepEqual(s, { ticked: [], missing: [] });
});

const shop = [
  { item: "onion", aisle: "Fruit and veg", packs: 1 },
  { item: "pasta", aisle: "Cupboard", packs: 2 },
  { item: "garlic", aisle: "Fruit and veg", packs: 0 },
];
const order = ["Fruit and veg", "Dairy", "Cupboard"];

test("the shop list splits into to buy by aisle, not found and already in the kitchen", () => {
  const g = shopGroups(shop, order, [], [], "Saturday's shop");
  assert.deepEqual(
    g.buying.map((l) => l.item),
    ["onion", "pasta"],
  );
  assert.deepEqual(g.gone, []);
  // Packs 0: the kitchen has enough.
  assert.deepEqual(
    g.covered.map((l) => l.item),
    ["garlic"],
  );
  // Dairy has nothing to buy, so it drops out; the rest keep store order.
  assert.deepEqual(
    g.byAisle.map((a) => [a.aisle, a.lines.map((l) => l.item)]),
    [
      ["Fruit and veg", ["onion"]],
      ["Cupboard", ["pasta"]],
    ],
  );
});

test("a line the shop didn't have goes to not found with the next shop", () => {
  const g = shopGroups(shop, order, [], ["pasta"], "Saturday's shop");
  assert.deepEqual(
    g.buying.map((l) => l.item),
    ["onion"],
  );
  assert.deepEqual(g.gone, [{ line: shop[1], to: "Saturday's shop" }]);
  assert.deepEqual(
    g.byAisle.map((a) => a.aisle),
    ["Fruit and veg"],
  );
  // No shop after this one.
  assert.deepEqual(shopGroups(shop, order, [], ["pasta"], null).gone, [{ line: shop[1], to: null }]);
});

test("a line the server moved on stays not found, and comes back to buying when found again", () => {
  const moved = { item: "milk", aisle: "Dairy", packs: 1 };
  const notFound = [{ line: moved, to: "Saturday's shop" }];
  const still = shopGroups(shop, order, notFound, ["milk"], "Saturday's shop");
  assert.deepEqual(still.gone, notFound);
  assert.ok(!still.buying.includes(moved));
  const found = shopGroups(shop, order, notFound, [], "Saturday's shop");
  assert.deepEqual(found.gone, []);
  assert.deepEqual(
    found.buying.map((l) => l.item),
    ["onion", "pasta", "milk"],
  );
  assert.deepEqual(
    found.byAisle.map((a) => a.aisle),
    order,
  );
});
