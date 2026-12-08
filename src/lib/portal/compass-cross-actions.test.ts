import { test } from "node:test";
import assert from "node:assert/strict";
import { collectCandidates } from "../compass/collect.ts";
import { CROSS_SIGNALS, CROSS_TODAY, crossDay } from "../compass/test-cross-day.ts";
import { checkAction } from "./compass-cards.ts";

// The cross-space signals' cards (#359) carry actions a tap can run: each passes the
// same re-check a tap makes, on the day it was made, and none of them is a new op.

test("each cross-space card's stored action passes the tap's re-check", () => {
  const cards = collectCandidates(crossDay(), []).filter((c) => CROSS_SIGNALS.includes(c.signalId));
  assert.equal(cards.length, CROSS_SIGNALS.length);
  for (const c of cards) {
    const run = checkAction({ actionOp: c.actionOp, actionArgs: c.actionArgs }, CROSS_TODAY);
    assert.ok(!("error" in run), c.signalId);
    if (run.op === "open") assert.match(run.href, /^\/(life\/money#|tasks\?)/, c.signalId);
  }
});

test("the overload move is the Schedule's own move, and goes stale once its day has passed", () => {
  const card = collectCandidates(crossDay(), []).find((c) => c.signalId === "study-gym-overload")!;
  assert.equal(card.actionOp, "schedule.move-block");
  const later = checkAction(card, "2026-12-07");
  assert.ok("error" in later);
});
