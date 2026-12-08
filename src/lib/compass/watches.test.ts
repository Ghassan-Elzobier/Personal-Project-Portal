import { test } from "node:test";
import assert from "node:assert/strict";
import { cardProblem } from "./wording.ts";
import { attention, snapshot, TODAY } from "./test-snapshot.ts";
import { isWatch, parseWatches, watchCards, watchLabel, type Watch } from "./watches.ts";
import type { KnownCard } from "./types.ts";

// Made-up logs only. TODAY is Monday 2026-11-16.
const protein = (grams: number[]) => ({
  target: 150,
  days: grams.map((protein, i) => ({ day: `2026-11-${String(15 - i).padStart(2, "0")}`, protein })),
});
const gym = (days: string[]) => ({
  sessions: days.map((day) => ({ day, workout: "a", finished: true, feel: null, notes: "" })),
  sets: [],
  lighterWeek: null,
  missing: [],
});
const watch = (kind: Watch["kind"], threshold: number): Watch[] => [{ kind, threshold }];

test("protein under target the set number of days running makes a card, numbers from code", () => {
  const s = snapshot({ nutrition: protein([100, 110, 120, 160]) });
  const [card] = watchCards(s, watch("protein-low", 3), [], 3);
  assert.equal(card.signalId, "watch-protein-low");
  assert.equal(card.text, "Protein was under your target on each of the last 3 days. A look at the meals ahead?");
  assert.equal(card.confidence, 1);
  assert.equal(cardProblem(card), null);
  assert.deepEqual(watchCards(s, watch("protein-low", 4), [], 3), [], "the fourth day reached target");
  assert.deepEqual(
    watchCards(snapshot({ nutrition: protein([100, 140, 120]) }), watch("protein-low", 3), [], 3),
    [],
    "140 g is 90% of 150 g: on target",
  );
  const gap = {
    target: 150,
    days: [
      { day: "2026-11-15", protein: 90 },
      { day: "2026-11-13", protein: 90 },
    ],
  };
  assert.deepEqual(
    watchCards(snapshot({ nutrition: gap }), watch("protein-low", 2), [], 3),
    [],
    "a day with no log breaks the run",
  );
});

test("no gym for the set number of days makes a card; no gym log at all makes none", () => {
  const [card] = watchCards(snapshot({ gym: gym(["2026-11-10", "2026-11-04"]) }), watch("no-gym", 5), [], 3);
  assert.equal(card.text, "The last gym session was on 10 Nov. Fancy an easy one when it suits you?");
  assert.deepEqual(watchCards(snapshot({ gym: gym(["2026-11-12"]) }), watch("no-gym", 5), [], 3), []);
  assert.deepEqual(watchCards(snapshot({ gym: gym([]) }), watch("no-gym", 5), [], 3), []);
});

test("recall cards ready at the set number make a card", () => {
  const s = snapshot({ attention: attention({ reviewsDue: 24 }) });
  assert.equal(watchCards(s, watch("recall-ready", 20), [], 3)[0].text.startsWith("24 recall cards"), true);
  assert.deepEqual(watchCards(s, watch("recall-ready", 30), [], 3), []);
});

test("a watch rests within its cooldown, and never takes more than the room", () => {
  const s = snapshot({ attention: attention({ reviewsDue: 24 }), gym: gym(["2026-11-01"]) });
  const both: Watch[] = [
    { kind: "no-gym", threshold: 5 },
    { kind: "recall-ready", threshold: 20 },
  ];
  assert.equal(watchCards(s, both, [], 3).length, 2);
  assert.equal(watchCards(s, both, [], 1).length, 1);
  const known: KnownCard[] = [{ signalId: "watch-recall-ready", dedupe: "x", createdOn: TODAY, open: false }];
  assert.deepEqual(
    watchCards(s, both, known, 3).map((c) => c.signalId),
    ["watch-no-gym"],
  );
  assert.deepEqual(watchCards(s, [], [], 3), [], "no watch set, no card");
});

test("only watches on the list, with one of their numbers, are set", () => {
  assert.equal(isWatch("protein-low", 3), true);
  assert.equal(isWatch("protein-low", 6), false);
  assert.equal(isWatch("anything", 3), false);
  assert.equal(watchLabel("protein-low", 3), "Protein under my target 3 days running");
  assert.deepEqual(
    parseWatches({
      watches: [
        { kind: "no-gym", threshold: 7 },
        { kind: "made-up", threshold: 1 },
      ],
    }),
    [{ kind: "no-gym", threshold: 7 }],
  );
  assert.deepEqual(parseWatches(null), []);
});
