import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NOT_CONNECTED,
  briefSection,
  cardTextIn,
  compassReport,
  metricsTable,
  parseMetrics,
  rates,
  retireCandidates,
  totals,
} from "./metrics.ts";
import { makeMetricsKey, metricsKeyHash, readMetricsKey } from "./metrics-key.ts";

// Made-up counts, shaped as public.compass_metrics returns them.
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
    row("example-often", 10, 6, { dismissed: 2, reasons: { not_useful: 1, wrong: 0, bad_timing: 1, other: 0 } }),
    row("example-rare", 8, 1, { dismissed: 4, less_like_this: 2, snoozed: 1 }),
    row("example-new", 2, 0),
  ],
  month_spend_usd: 3.456,
  month_model_runs: 12,
  month_code_runs: 3,
};

test("the counts are kept to numbers and signal ids, whatever else comes back", () => {
  const m = parseMetrics({
    ...raw,
    signals: [
      ...raw.signals,
      { ...row("Not An Id", 3, 1) },
      { ...row("example-leak", 1, 1), text: "A made-up card text.", why: "A made-up why." },
    ],
    text: "A made-up card text.",
  });
  assert.ok(m);
  assert.deepEqual(
    m.signals.map((s) => s.signalId),
    ["example-leak", "example-new", "example-often", "example-rare"],
  );
  assert.equal(JSON.stringify(m).includes("made-up"), false);
  assert.equal(m.monthSpendUsd, 3.46);
  assert.equal(parseMetrics("nope"), null);
  assert.equal(parseMetrics({ signals: "x" }), null);
});

test("acceptance and dismiss rates are shares of the cards shown", () => {
  const m = parseMetrics(raw);
  assert.ok(m);
  assert.deepEqual(rates(m.signals[1]), { acted: 0.6, dismissed: 0.2 });
  assert.deepEqual(rates(m.signals[2]), { acted: 0.125, dismissed: 0.75 });
  assert.deepEqual(rates({ shown: 0, acted: 0, dismissed: 0, lessLikeThis: 0 }), { acted: 0, dismissed: 0 });
  assert.deepEqual(totals(m), { shown: 20, acted: 7, dismissed: 6, lessLikeThis: 2 });
});

test("a signal acted on under 15% over four weeks, with enough cards, is one to retire", () => {
  const m = parseMetrics(raw);
  assert.ok(m);
  assert.deepEqual(
    retireCandidates(m).map((s) => s.signalId),
    ["example-rare"],
  );
  // Too short a window says nothing.
  assert.deepEqual(retireCandidates({ ...m, days: 7 }), []);
});

test("the brief shows the counts, or says they aren't connected and carries on", () => {
  const m = parseMetrics(raw);
  assert.ok(m);
  const table = metricsTable(m);
  assert.ok(table.includes("| `example-rare` † | 8 | 1 | 1 | 4 | 2 | 0 / 0 / 0 / 0 | 13% | 75% |"));
  assert.ok(table.includes("| All | 20 | 7 | – | 6 | 2 | – | 35% | 40% |"));
  assert.match(table.at(-1) ?? "", /\$3\.46 of its \$20 cap; 12 runs used Claude's cards, 3 fell back/);
  const off = briefSection(null).join("\n");
  assert.match(off, /^## Compass's counts/);
  assert.ok(off.includes(NOT_CONNECTED));
  assert.equal(cardTextIn(briefSection(m).join("\n")), false);
});

test("text holding a card's words or fields is spotted", () => {
  for (const text of [
    '{"signal_id": "example", "text": "Chicken is best used today. Cook it tonight?"}',
    '"why": "A made-up reason."',
    'evidence_ids: ["bill:1"]',
    'action_args = {"href": "/life/money"}',
    'The card said "Have a look in Money?" twice this week.',
    "One Compass card read: “Move the study block to 18:00?”",
  ])
    assert.equal(cardTextIn(text), true, text);
  for (const text of [
    "`money-look` was acted on 13% of the time over four weeks.",
    "src/lib/compass/signals/money-look.ts sets `evidenceIds: [p.key]` and `actionArgs: { href: p.href }`.",
    "The card's text is checked by cardProblem in src/lib/compass/wording.ts.",
    "Dismissed cards give a reason category: not_useful, wrong or bad_timing.",
  ])
    assert.equal(cardTextIn(text), false, text);
});

test("the key carries the database's address and anon key, and only its hash is stored", () => {
  const { secret, hash } = makeMetricsKey("https://example.supabase.co/", "example-anon-key");
  const read = readMetricsKey(secret);
  assert.ok(read);
  assert.equal(read.url, "https://example.supabase.co");
  assert.equal(read.anon, "example-anon-key");
  assert.equal(metricsKeyHash(read.key), hash);
  assert.equal(secret.includes(read.key), false, "the random key is not readable at a glance");
  assert.notEqual(makeMetricsKey("https://example.supabase.co", "a").hash, hash);
  for (const bad of [undefined, "", "not-a-key", "cmk1.!!!", `cmk1.${Buffer.from("{}").toString("base64url")}`])
    assert.equal(readMetricsKey(bad), null, String(bad));
});

test("the factory's metrics give acceptance and dismiss rates, and the signals to retire", () => {
  const m = parseMetrics(raw);
  assert.ok(m);
  assert.deepEqual(compassReport(m).slice(1), [
    "Over 28 days: 20 cards, acceptance 35%, dismissed 40%.",
    "- example-new: 2 shown, acceptance 0%, dismissed 0%",
    "- example-often: 10 shown, acceptance 60%, dismissed 20%",
    "- example-rare: 8 shown, acceptance 13%, dismissed 75%",
    "To retire (acted on under 15% over four weeks): example-rare.",
  ]);
  assert.equal(compassReport(null)[1], NOT_CONNECTED);
});
