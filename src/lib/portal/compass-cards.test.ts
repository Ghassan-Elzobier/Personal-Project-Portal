import { test } from "node:test";
import assert from "node:assert/strict";
import { actionLabel, checkAction, isDismissReason, parseCards } from "./compass-cards.ts";

// Made-up cards on a made-up Wednesday.
const TODAY = "2026-11-18";

const row = (over: Record<string, unknown> = {}) => ({
  id: 1,
  signal_id: "recall-due",
  kind: "notify",
  space: "work",
  text: "Example: a few recall cards are ready. A short review?",
  why: "They came due today.",
  confidence: 0.5,
  evidence_ids: [],
  action_op: "open",
  action_args: { href: "/study" },
  created_at: "2026-11-18T07:00:00Z",
  expires_at: "2026-11-19",
  ...over,
});

test("cards come most sure first, then oldest, and unreadable rows are left out", () => {
  const cards = parseCards([
    row({ id: 1, confidence: 0.4, created_at: "2026-11-18T07:00:00Z" }),
    row({ id: 2, confidence: 0.9 }),
    row({ id: 3, confidence: 0.4, created_at: "2026-11-17T07:00:00Z" }),
    { id: "x", text: 4 },
    null,
  ]);
  assert.deepEqual(
    cards.map((c) => c.id),
    [2, 3, 1],
  );
  assert.equal(cards[0].actionOp, "open");
  assert.deepEqual(cards[0].actionArgs, { href: "/study" });
  assert.deepEqual(parseCards(null), []);
});

test("open goes only to a page in the portal", () => {
  const open = (href: unknown) => checkAction({ actionOp: "open", actionArgs: { href } }, TODAY);
  assert.deepEqual(open("/jobs?view=applications&role=42"), { op: "open", href: "/jobs?view=applications&role=42" });
  for (const bad of ["https://example.test", "//example.test", "/\\example.test", "javascript:alert(1)", "", 7, null])
    assert.ok("error" in open(bad), `refuses ${String(bad)}`);
});

test("an op outside the fixed list runs nothing", () => {
  assert.ok("error" in checkAction({ actionOp: "money.move", actionArgs: {} }, TODAY));
  assert.ok("error" in checkAction({ actionOp: null, actionArgs: {} }, TODAY));
});

test("a block move is read again: source, id, a day from today and a time inside the day", () => {
  const move = { source: "session", id: "life-1", date: TODAY, start: 18 * 60, duration: 60 };
  assert.deepEqual(checkAction({ actionOp: "schedule.move-block", actionArgs: move }, TODAY), {
    op: "schedule.move-block",
    move,
  });
  for (const bad of [
    { source: "bank" },
    { id: "" },
    { date: "2026-11-17" },
    { date: "2026-02-30" },
    { start: 23 * 60 + 30, duration: 60 },
    { start: 600.5 },
    { duration: 0 },
    { start: "600" },
  ])
    assert.ok(
      "error" in checkAction({ actionOp: "schedule.move-block", actionArgs: { ...move, ...bad } }, TODAY),
      JSON.stringify(bad),
    );
});

test("a lighter week is this week's, never a past or future one", () => {
  const lighter = (day: unknown) => checkAction({ actionOp: "gym.lighter-week", actionArgs: { day } }, TODAY);
  assert.deepEqual(lighter(TODAY), { op: "gym.lighter-week", day: TODAY });
  assert.deepEqual(lighter("2026-11-16"), { op: "gym.lighter-week", day: "2026-11-16" });
  for (const bad of ["2026-11-15", "2026-11-19", "soon", null]) assert.ok("error" in lighter(bad), String(bad));
});

test("the main button offers, and dismiss reasons are the three categories", () => {
  assert.equal(actionLabel("open"), "Take a look");
  assert.equal(actionLabel("gym.lighter-week"), "Take a lighter week");
  assert.equal(actionLabel("schedule.move-block"), "Move it");
  assert.ok(isDismissReason("bad_timing"));
  assert.ok(!isDismissReason("rude"));
});
