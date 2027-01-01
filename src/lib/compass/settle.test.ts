import { test } from "node:test";
import assert from "node:assert/strict";
import type { Block } from "../portal/schedule.ts";
import { collectCards, dedupeKey, settleable, withSettled } from "./collect.ts";
import { CROSS_SIGNAL } from "./compose.ts";
import { IDEA_SIGNAL } from "./idea.ts";
import { studyMissed } from "./signals/study-missed.ts";
import { attention, snapshot, TODAY } from "./test-snapshot.ts";
import type { KnownCard, Signal } from "./types.ts";

// settleable: an open card whose reason has passed (done from another page) closes by itself.

const at = (h: number, m = 0) => h * 60 + m;
const block: Block = {
  id: `t1:${TODAY}`,
  source: "asana",
  title: "Ch 3 Example grids",
  date: TODAY,
  start: at(7),
  end: at(8),
  url: "/tasks?task=t1",
  editable: true,
  project: "Example book",
  taskGid: "t1",
};
const studyAt = (logs: { taskGid: string; date: string; minutes: number }[] = []) =>
  snapshot({ now: at(9, 20), study: { blocks: [block], kept: { logs, lastDay: "2026-11-22" } } });
const open = (signalId: string, subject = "old"): KnownCard => ({
  signalId,
  dedupe: dedupeKey(signalId, subject),
  createdOn: TODAY,
  open: true,
});

test("an open study-missed card settles once its block has a session logged, and not before", () => {
  const [card] = collectCards(studyAt(), [], [studyMissed]);
  assert.ok(card, "the passed block makes a study-missed card");
  const known: KnownCard = { signalId: card.signalId, dedupe: card.dedupe, createdOn: TODAY, open: true };
  const logged = studyAt([{ taskGid: "t1", date: TODAY, minutes: at(9) }]);

  assert.deepEqual(settleable(studyAt(), [known]), [], "an unchanged snapshot settles nothing");
  assert.deepEqual(settleable(logged, [known]), [card.dedupe], "a session logged on the block settles it");
  assert.deepEqual(settleable(logged, [{ ...known, open: false }]), [], "a card no longer open is left alone");
  assert.deepEqual(settleable(snapshot({ now: at(9, 20) }), [known]), [], "a study read that failed settles nothing");
});

test("a settled card no longer counts as open, so its slot is free", () => {
  const cards = [open("example-a"), open("example-b"), { ...open("example-c"), open: false }];
  assert.deepEqual(
    withSettled(cards, [dedupeKey("example-a", "old"), dedupeKey("example-c", "old")]).map((k) => k.open),
    [false, true, false],
  );
});

test("watch, idea and cross cards, and a signal that lists no reads, are never settled", () => {
  const s = snapshot({ attention: attention(), study: { blocks: [], kept: { logs: [], lastDay: "2026-11-22" } } });
  const cards = ["watch-protein", IDEA_SIGNAL, CROSS_SIGNAL, "job-next-step"].map((id) => open(id));
  assert.deepEqual(settleable(s, cards), []);
});

test("a signal that lists its reads settles a card it no longer proposes, only with those reads in", () => {
  const gone: Signal = {
    id: "example-gone",
    space: "life",
    kind: "notify",
    cooldownDays: 1,
    action: "open",
    reads: ["attention"],
    propose: () => null,
  };
  const moved: Signal = {
    ...gone,
    id: "example-moved",
    propose: () => ({
      text: "Example. Have a look?",
      why: "Made up.",
      confidence: 0.5,
      evidenceIds: [],
      actionArgs: { href: "/" },
      expiresAt: "2026-11-17",
      subject: "new",
    }),
  };
  const known = [open("example-gone"), open("example-moved"), open("example-moved", "new")];
  assert.deepEqual(settleable(snapshot({ attention: attention() }), known, [gone, moved]), [
    dedupeKey("example-gone", "old"),
    dedupeKey("example-moved", "old"),
  ]);
  assert.deepEqual(settleable(snapshot(), known, [gone, moved]), [], "attention unread: nothing settles");
});
