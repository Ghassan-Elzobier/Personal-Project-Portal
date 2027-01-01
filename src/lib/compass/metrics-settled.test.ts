import { test } from "node:test";
import assert from "node:assert/strict";
import { briefSection, cardTextIn, compassReport, parseMetrics, retireCandidates, settledLine } from "./metrics.ts";

// Made-up counts, shaped as public.compass_metrics returns them: `settled` only on a
// signal that has settled cards.
const row = (signal_id: string, shown: number, acted: number, more: object = {}) => ({
  signal_id,
  shown,
  acted,
  snoozed: 0,
  dismissed: 0,
  less_like_this: 0,
  reasons: { not_useful: 0, wrong: 0, bad_timing: 0, other: 0 },
  ...more,
});
const raw = {
  days: 28,
  signals: [
    row("example-done-elsewhere", 6, 0, { settled: 5 }),
    row("example-ignored", 6, 0),
    row("example-often", 10, 6),
  ],
  month_spend_usd: 0,
  month_model_runs: 0,
  month_code_runs: 0,
};

test("settled counts are read, and are 0 when the database leaves them out", () => {
  const m = parseMetrics({ ...raw, signals: [...raw.signals, row("example-bad", 2, 0, { settled: "2" })] });
  assert.ok(m);
  assert.deepEqual(
    m.signals.map((s) => [s.signalId, s.settled]),
    [
      ["example-bad", 0],
      ["example-done-elsewhere", 5],
      ["example-ignored", 0],
      ["example-often", 0],
    ],
  );
});

test("a signal whose cards were mostly settled is not one to retire; one left unanswered still is", () => {
  const m = parseMetrics(raw);
  assert.ok(m);
  assert.deepEqual(
    retireCandidates(m).map((s) => s.signalId),
    ["example-ignored"],
  );
});

test("the brief and the factory's metrics list the settled cards per signal", () => {
  const m = parseMetrics(raw);
  assert.ok(m);
  const line = settledLine(m);
  assert.ok(line);
  assert.match(line, /`example-done-elsewhere` 5 of 6\.$/);
  assert.ok(briefSection(m).includes(line));
  assert.ok(
    briefSection(m).some((l) => l.startsWith("| `example-done-elsewhere` | 6 | 0 |")),
    "no † on it",
  );
  assert.equal(cardTextIn(briefSection(m).join("\n")), false);
  const report = compassReport(m);
  assert.ok(report.includes(line));
  assert.equal(report.at(-1), "To retire (acted on under 15% over four weeks): example-ignored.");
  assert.equal(settledLine(parseMetrics({ ...raw, signals: [row("example-often", 10, 6)] })!), null);
});
