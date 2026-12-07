import { test } from "node:test";
import assert from "node:assert/strict";
import { searchSize, searchWeeks, type ComboDish, type ComboItem, type ComboProblem } from "./combo.ts";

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

test("a session whose two places feed different numbers tries both orders of its dishes", () => {
  // Made-up packs: chicken in 200 g packs at £2, beef in 400 g packs at £4.
  const items = [item("chicken", { perPack: 200, pence: 200 }), item("beef", { perPack: 400, pence: 400 })];
  const forPortions = (portions: number) => [dish("A", [[0, 100 * portions]]), dish("B", [[1, 100 * portions]])];
  // The first place feeds four, the second two: beef fits the first, chicken the second.
  const p: ComboProblem = {
    items,
    base: [0, 0],
    places: [
      { session: 0, dishes: forPortions(4) },
      { session: 0, dishes: forPortions(2) },
    ],
    perPound: 1,
    perItem: 0.15,
  };
  const { cheapest } = searchWeeks(p);
  const week = cheapest[0];
  assert.deepEqual(
    week.picks.map((d, i) => p.places[i].dishes[d].key),
    ["B", "A"],
  );
  assert.equal(week.pence, 600, "one beef pack and one chicken pack");
  assert.equal(week.waste, 0);
  assert.equal(searchSize(p), 2, "both orders are counted");
});
