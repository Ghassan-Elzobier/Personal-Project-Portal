import { test } from "node:test";
import assert from "node:assert/strict";
import { CAP_USD, costOf, HAIKU, monthOf, pickModel, SONNET, worstCost } from "./spend.ts";

test("a call costs its tokens at the model's prices, cache writes and reads included", () => {
  const usage = { input: 1_000_000, output: 1_000_000, cacheWrite: 1_000_000, cacheRead: 1_000_000 };
  assert.equal(costOf(SONNET, usage), 2 + 10 + 2.5 + 0.1);
  assert.equal(costOf(HAIKU, usage), 0.1 + 0.5 + 0.125 + 0.01);
  assert.equal(costOf(SONNET, { input: 1500, output: 400, cacheWrite: 0, cacheRead: 900 }), 0.00709);
});

test("below $16 a month the composer asks Sonnet, from $16 Haiku", () => {
  assert.equal(pickModel(0), SONNET);
  assert.equal(pickModel(15.9), SONNET);
  assert.equal(pickModel(16), HAIKU);
  assert.equal(pickModel(19.5), HAIKU);
});

test("at $20 it asks nothing, and no call can take the month past $20", () => {
  assert.equal(pickModel(20), null);
  assert.equal(pickModel(25), null);
  assert.equal(pickModel(CAP_USD - worstCost(HAIKU) / 2), null);
  for (let spent = 0; spent < 21; spent += 0.01) {
    const model = pickModel(spent);
    if (model) assert.ok(spent + worstCost(model) <= CAP_USD, `$${spent} with ${model}`);
  }
});

test("a total that can't be read asks nothing", () => {
  assert.equal(pickModel(Number.NaN), null);
  assert.equal(pickModel(-1), null);
});

test("the month is the owner's: the first of the month today falls in", () => {
  assert.equal(monthOf("2026-12-31"), "2026-12-01");
  assert.equal(monthOf("2027-01-01"), "2027-01-01");
});
