import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMetrics, parsePushCounts, pushLine } from "./metrics.ts";

const raw = { days: 28, signals: [], month_spend_usd: 0, month_model_runs: 0, month_code_runs: 0 };

test("push counts are kept to whole numbers, and are absent when not asked for", () => {
  assert.deepEqual(
    parsePushCounts({
      ...raw,
      push: { turned_on: 2, turned_off: 1, sent: 5, endpoint: "https://push.example.test/x" },
    }),
    { turnedOn: 2, turnedOff: 1, sent: 5 },
  );
  assert.deepEqual(parsePushCounts({ ...raw, push: { turned_on: "2", turned_off: -1, sent: 1.5 } }), {
    turnedOn: 0,
    turnedOff: 0,
    sent: 0,
  });
  assert.equal(parsePushCounts(raw), null);
  assert.equal(parsePushCounts("nope"), null);
  assert.ok(parseMetrics({ ...raw, push: { turned_on: 1, turned_off: 1, sent: 1 } }));
});

test("the push line counts opt-outs and pushes sent", () => {
  assert.equal(
    pushLine({ turnedOn: 1, turnedOff: 2, sent: 3 }),
    "Push over 28 days: 3 sent; turned on 1 time, turned off 2 times (opt-outs).",
  );
  assert.match(pushLine(null), /no counts/);
});
