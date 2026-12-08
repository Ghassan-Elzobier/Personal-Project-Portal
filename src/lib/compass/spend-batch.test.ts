import { test } from "node:test";
import assert from "node:assert/strict";
import { batchCostOf, CAP_USD, HAIKU, pickBatchModel, SONNET, worstBatchCost, worstCost } from "./spend.ts";

test("a batched request costs half the same call", () => {
  const usage = { input: 1_000_000, output: 1_000_000, cacheWrite: 0, cacheRead: 0 };
  assert.equal(batchCostOf(SONNET, usage), 6);
  assert.equal(batchCostOf(HAIKU, usage), 0.3);
  assert.equal(batchCostOf(SONNET, { input: 1500, output: 400, cacheWrite: 0, cacheRead: 900 }), 0.003545);
  assert.equal(worstBatchCost(SONNET), worstCost(SONNET) / 2);
});

test("a batch switches to Haiku from $16, and never takes the month past $20 at its most", () => {
  assert.equal(pickBatchModel(0, 2), SONNET);
  assert.equal(pickBatchModel(16, 2), HAIKU);
  assert.equal(pickBatchModel(20, 1), null);
  assert.equal(pickBatchModel(Number.NaN, 1), null);
  assert.equal(pickBatchModel(1, 0), null);
  for (let spent = 0; spent < 21; spent += 0.01) {
    const model = pickBatchModel(spent, 2);
    if (model) assert.ok(spent + worstBatchCost(model) * 2 <= CAP_USD, `$${spent} with ${model}`);
  }
});
