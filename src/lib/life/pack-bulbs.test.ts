import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_RULES } from "./allergens.ts";
import { INGREDIENTS, type Ingredient } from "./ingredients.ts";
import { linkDisagrees, packFromLink, packUnits, savedPack } from "./pack.ts";
import { buildList, delivery, packInItemUnit, packLabel, type Product } from "./shopping.ts";

const product = (slug: string) => `https://www.sainsburys.co.uk/gol-ui/product/${slug}`;

// Garlic is counted in cloves but sold in bulbs: a link's "x4" is four bulbs.
const garlic = INGREDIENTS.get("garlic") as Ingredient;
const garlicX4 = product("example-garlic-x4");
const garlicProduct = (packQty: number, packUnit: Product["packUnit"], url = garlicX4): Product => ({
  item: "garlic",
  url,
  name: "Example garlic",
  packQty,
  packUnit,
  pence: 87,
  checked: [],
});
const garlicWeek = (products: Product[]) =>
  buildList([{ item: "garlic", qty: 14, firstUse: "2026-11-16", uses: ["x"] }], [], products, NO_RULES, null)[0];

test("garlic's link count is bulbs, and a bulb is the catalogue's cloves", () => {
  assert.deepEqual(packUnits(garlic), ["bulb", "each", "g"]);
  assert.deepEqual(packFromLink(packUnits(garlic), garlicX4), { qty: 4, unit: "bulb" });
  // Anything without bulbs keeps the link's count as it is.
  assert.deepEqual(packFromLink(packUnits({ unit: "each" }), product("example-potatoes-x4")), { qty: 4, unit: "each" });
  assert.equal(packInItemUnit(garlic, 4, "bulb"), 40);
  assert.equal(packInItemUnit(garlic, garlic.pack.qty, garlic.pack.unit), 40);
  assert.equal(packLabel(4, "bulb"), "4 bulbs");
  assert.equal(packLabel(1, "bulb"), "1 bulb");
});

test("a week that needs 14 cloves buys one pack of four bulbs, not four packs", () => {
  const line = garlicWeek([garlicProduct(4, "bulb")]);
  assert.equal(line.packs, 1);
  assert.equal(line.pence, 87);
  assert.deepEqual(
    delivery([line], ["garlic"], "2026-11-16").map((d) => d.add),
    [40],
  );
});

test("a single large bulb is saved as 1 bulb, or by weight, and a 14-clove week buys two", () => {
  const url = product("example-large-garlic");
  assert.equal(garlicWeek([garlicProduct(1, "bulb", url)]).packs, 2);
  // About 60 g counts as 12 cloves at 5 g a clove.
  assert.equal(packInItemUnit(garlic, 60, "g"), 12);
  assert.equal(garlicWeek([garlicProduct(60, "g", url)]).packs, 2);
});

test("a garlic pack saved in bulbs agrees with its x4 link, and one saved as 4 cloves is put right", () => {
  assert.equal(linkDisagrees(garlic, garlicProduct(4, "bulb")), null);
  assert.deepEqual(savedPack(garlic, garlicProduct(4, "each")), { qty: 4, unit: "bulb" });
  // Cloves that aren't the link's count were typed on purpose and stay as they are.
  assert.deepEqual(savedPack(garlic, garlicProduct(40, "each")), { qty: 40, unit: "each" });
  assert.deepEqual(savedPack({ unit: "each" }, { url: product("example-potatoes-x4"), packQty: 4, packUnit: "each" }), {
    qty: 4,
    unit: "each",
  });
  // Left unread, the old save would have bought four packs.
  assert.equal(garlicWeek([garlicProduct(4, "each")]).packs, 4);
  const { qty, unit } = savedPack(garlic, garlicProduct(4, "each"));
  assert.equal(garlicWeek([garlicProduct(qty, unit)]).packs, 1);
});
