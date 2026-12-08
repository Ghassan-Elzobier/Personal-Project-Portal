import { test } from "node:test";
import assert from "node:assert/strict";
import type { CandidateCard } from "./types.ts";
import { cardProblem, outside } from "./wording.ts";

const card = (over: Partial<CandidateCard> = {}): CandidateCard => ({
  signalId: "example-signal",
  kind: "notify",
  space: "life",
  text: "Example curry is best eaten today. Have it for a meal?",
  why: "Cooked 14 Nov.",
  confidence: 0.5,
  evidenceIds: [],
  actionOp: "open",
  actionArgs: {},
  expiresAt: "2026-11-17",
  dedupe: "example-signal:b1",
  ...over,
});

test("outside text loses links, line breaks and exclamation marks, and is shortened", () => {
  assert.equal(outside("EXAMPLE SHOP!\nhttps://example.test/a www.example.test"), "EXAMPLE SHOP");
  assert.equal(outside("x".repeat(80), 10), `${"x".repeat(9)}…`);
  assert.equal(outside(null), "");
});

test("a kind card within the table's limits passes", () => {
  assert.equal(cardProblem(card()), null);
});

test("harsh or urgent wording is refused", () => {
  for (const text of [
    "Cook it now!",
    "You missed your study block.",
    "Keep your streak going.",
    "Don't forget the rent.",
    "Only 2 left to do.",
    "This is overdue.",
  ]) {
    assert.notEqual(cardProblem(card({ text })), null, text);
  }
  assert.notEqual(cardProblem(card({ why: "Hurry, it is urgent." })), null);
});

test("cards outside the table's limits are refused", () => {
  assert.notEqual(cardProblem(card({ signalId: "Not Kebab" })), null);
  assert.notEqual(cardProblem(card({ text: " " })), null);
  assert.notEqual(cardProblem(card({ text: "a".repeat(301) })), null);
  assert.notEqual(cardProblem(card({ why: "a".repeat(501) })), null);
  assert.notEqual(cardProblem(card({ confidence: 1.5 })), null);
  assert.notEqual(cardProblem(card({ evidenceIds: Array.from({ length: 21 }, (_, i) => `e${i}`) })), null);
  assert.notEqual(cardProblem(card({ dedupe: "ab" })), null);
  assert.notEqual(cardProblem(card({ expiresAt: "tomorrow" })), null);
});
