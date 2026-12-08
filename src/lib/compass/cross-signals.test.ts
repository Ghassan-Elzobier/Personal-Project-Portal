import { test } from "node:test";
import assert from "node:assert/strict";
import { collectCandidates, collectCards, dedupeKey, MAX_CARDS } from "./collect.ts";
import { CROSS_SIGNALS as NEW, CROSS_TODAY as TODAY, crossDay as day } from "./test-cross-day.ts";
import type { KnownCard } from "./types.ts";
import { cardProblem } from "./wording.ts";

// The cross-space signals (#359) go through the same budget, quiet hours, cooldowns and
// dedupe as every other signal.

const at = (h: number) => h * 60;
const found = (k: KnownCard[] = [], s = day()) => collectCandidates(s, k).map((c) => c.signalId);

test("each cross-space signal fires on the made-up day, well worded", () => {
  const cards = collectCandidates(day(), []).filter((c) => NEW.includes(c.signalId));
  assert.deepEqual(cards.map((c) => c.signalId).sort(), [...NEW].sort());
  for (const c of cards) {
    assert.equal(cardProblem(c), null, c.signalId);
  }
});

test("the budget keeps at most 3, and fewer beside open cards", () => {
  assert.ok(collectCards(day(), []).length <= MAX_CARDS);
  const open = (id: string): KnownCard => ({ signalId: id, dedupe: `${id}:x`, createdOn: TODAY, open: true });
  assert.equal(collectCards(day(), [open("a"), open("b")]).length, 1);
  assert.deepEqual(collectCards(day(), [open("a"), open("b"), open("c")]), []);
});

test("quiet hours keep them all quiet", () => {
  assert.deepEqual(found([], day({ now: at(22) })), []);
});

test("a cooldown or a card the owner already has keeps each one quiet", () => {
  for (const id of NEW) {
    const recent: KnownCard = { signalId: id, dedupe: `${id}:other`, createdOn: TODAY, open: false };
    assert.ok(!found([recent]).includes(id), `${id} cooling`);
    const same = collectCandidates(day(), []).find((c) => c.signalId === id)!;
    // A card made before the cooldown began, with the same subject: de-duplicated.
    const old: KnownCard = { signalId: id, dedupe: same.dedupe, createdOn: "2026-11-01", open: false };
    assert.ok(!found([old]).includes(id), `${id} dedupe`);
    assert.equal(same.dedupe.startsWith(dedupeKey(id, "")), true);
  }
});
