import { test } from "node:test";
import assert from "node:assert/strict";
import { collectCards, dedupeKey, inQuietHours, MAX_CARDS } from "./collect.ts";
import { SIGNALS } from "./signals/index.ts";
import { attention, food, snapshot, TODAY } from "./test-snapshot.ts";
import { cardProblem } from "./wording.ts";
import { CARD_ACTIONS, type KnownCard, type Proposal, type Signal } from "./types.ts";

// Made-up signals, so the rules are tested apart from what any real signal notices.
const proposal = (subject: string, confidence = 0.5): Proposal => ({
  text: `Example ${subject}. Have a look?`,
  why: "Made up for the test.",
  confidence,
  evidenceIds: [],
  actionArgs: { href: "/" },
  expiresAt: "2026-11-17",
  subject,
});
const signal = (id: string, p: Proposal | null = proposal(id), cooldownDays = 2): Signal => ({
  id,
  space: "life",
  kind: "notify",
  cooldownDays,
  action: "open",
  propose: () => p,
});
const known = (signalId: string, createdOn: string, open = false, subject = "old"): KnownCard => ({
  signalId,
  dedupe: dedupeKey(signalId, subject),
  createdOn,
  open,
});
const ids = (cards: { signalId: string }[]) => cards.map((c) => c.signalId);

test("a firing signal becomes a card shaped like a compass_cards row", () => {
  assert.deepEqual(collectCards(snapshot(), [], [signal("example-one")]), [
    {
      signalId: "example-one",
      kind: "notify",
      space: "life",
      text: "Example example-one. Have a look?",
      why: "Made up for the test.",
      confidence: 0.5,
      evidenceIds: [],
      actionOp: "open",
      actionArgs: { href: "/" },
      expiresAt: "2026-11-17",
      dedupe: "example-one:example-one",
    },
  ]);
});

test("at most three cards a run, the surest first, ties in the list's order", () => {
  const signals = [
    signal("a", proposal("a", 0.5)),
    signal("b", proposal("b", 0.9)),
    signal("c", proposal("c", 0.5)),
    signal("d", proposal("d", 0.7)),
    signal("e", proposal("e", 0.2)),
  ];
  assert.equal(MAX_CARDS, 3);
  assert.deepEqual(ids(collectCards(snapshot(), [], signals)), ["b", "d", "a"]);
});

test("the budget counts the cards still open", () => {
  const signals = [signal("a"), signal("b"), signal("c")];
  assert.deepEqual(ids(collectCards(snapshot(), [known("x", "2026-11-10", true)], signals)), ["a", "b"]);
  const full = ["x", "y", "z"].map((s) => known(s, "2026-11-10", true));
  assert.deepEqual(collectCards(snapshot(), full, signals), []);
  // Answered cards take no room.
  const answered = ["x", "y", "z"].map((s) => known(s, "2026-11-10", false));
  assert.equal(collectCards(snapshot(), answered, signals).length, 3);
});

test("no new cards in quiet hours, from 21:00 until 07:00", () => {
  const s = [signal("a")];
  assert.deepEqual(collectCards(snapshot({ now: 21 * 60 }), [], s), []);
  assert.deepEqual(collectCards(snapshot({ now: 23 * 60 + 59 }), [], s), []);
  assert.deepEqual(collectCards(snapshot({ now: 6 * 60 + 59 }), [], s), []);
  assert.equal(collectCards(snapshot({ now: 7 * 60 }), [], s).length, 1);
  assert.equal(collectCards(snapshot({ now: 20 * 60 + 59 }), [], s).length, 1);
  assert.equal(inQuietHours(12 * 60, { from: 12 * 60, until: 13 * 60 }), true, "a window within one day");
});

test("a signal stays quiet within its cooldown after any card it made", () => {
  const s = [signal("a", proposal("new"), 3)];
  assert.deepEqual(collectCards(snapshot(), [known("a", "2026-11-14")], s), [], "two days ago");
  assert.equal(collectCards(snapshot(), [known("a", "2026-11-13")], s).length, 1, "three days ago: cooled");
  assert.equal(collectCards(snapshot(), [known("other", TODAY)], s).length, 1, "another signal's card");
});

test("a card the owner already has, open or answered, is not made again", () => {
  const s = [signal("a", proposal("same"), 1)];
  assert.deepEqual(collectCards(snapshot(), [known("a", "2026-11-01", false, "same")], s), []);
  assert.equal(collectCards(snapshot(), [known("a", "2026-11-01", false, "other")], s).length, 1);
  // Two signals proposing the same key in one run make one card.
  const twin: Signal = { ...signal("a", proposal("same")), id: "a" };
  assert.equal(collectCards(snapshot(), [], [twin, twin]).length, 1);
});

test("a card with harsh wording, or one already expired, is dropped", () => {
  const harsh = signal("a", { ...proposal("a"), text: "You missed it again!" });
  const expired = signal("b", { ...proposal("b"), expiresAt: TODAY });
  assert.deepEqual(
    collectCards(snapshot(), [], [harsh, expired, signal("c")]).map((c) => c.signalId),
    ["c"],
  );
});

test("every signal has a unique kebab-case id, a cooldown of days and an action from the fixed list", () => {
  const seen = new Set<string>();
  for (const s of SIGNALS) {
    assert.match(s.id, /^[a-z0-9-]{1,60}$/);
    assert.ok(!seen.has(s.id), `'${s.id}' twice`);
    seen.add(s.id);
    assert.ok(Number.isInteger(s.cooldownDays) && s.cooldownDays >= 1, s.id);
    assert.ok(CARD_ACTIONS.includes(s.action), s.id);
  }
});

test("with nothing in the snapshot, no real signal speaks", () => {
  assert.deepEqual(collectCards(snapshot(), []), []);
});

test("real signals firing together share the budget, the surest first, each card fit to store", () => {
  const s = snapshot({
    attention: attention({
      reviewsDue: 2,
      blocked: [{ name: "Example task", url: "/tasks?task=t1" }],
      jobs: {
        actions: [{ gid: "r1", company: "Example Ltd", next_action: "reply", next_action_on: TODAY }],
        unplanned: 0,
      },
    }),
    leftovers: [
      {
        gid: "b1",
        recipe: "example-curry",
        name: "Example curry",
        meal: "main",
        left: 2,
        where: "fridge",
        cookedOn: "2026-11-14",
        eatBy: TODAY,
        ownCall: false,
      },
    ],
    food: food(),
  });
  const cards = collectCards(s, []);
  assert.deepEqual(ids(cards), ["food-use-today", "job-next-step", "blocked-task"]);
  for (const c of cards) assert.equal(cardProblem(c), null, c.signalId);
  // Later that day, with those three answered and cooling, recall's card has room.
  assert.deepEqual(
    ids(
      collectCards(
        s,
        cards.map((c) => ({ ...c, createdOn: TODAY, open: false })),
      ),
    ),
    ["recall-due"],
  );
});
