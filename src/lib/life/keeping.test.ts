import { test } from "node:test";
import assert from "node:assert/strict";
import { isFrozen, type StockRow } from "./shopping.ts";
import { keepingChanges, keepingNow, keepingProblem, latestFresh } from "./keeping.ts";

const TODAY = "2026-11-16";
const row = (packs: { qty: number; goodUntil: string | null }[]): StockRow => ({
  item: "broccoli",
  qty: packs.reduce((t, p) => t + p.qty, 0),
  status: null,
  goodUntil: packs[0]?.goodUntil ?? null,
  packs,
});

test("freezing moves every dated pack onto the frozen pack, past its date or not", () => {
  const r = row([
    { qty: 200, goodUntil: "2026-11-14" },
    { qty: 150, goodUntil: "2026-11-18" },
    { qty: 100, goodUntil: null },
  ]);
  assert.deepEqual(keepingChanges(r, "broccoli", { frozen: true }), [
    { item: "broccoli", qty: -200, good_until: "2026-11-14" },
    { item: "broccoli", qty: -150, good_until: "2026-11-18" },
    { item: "broccoli", qty: 350, good_until: null },
  ]);
  assert.ok(isFrozen("broccoli", { goodUntil: null }));
});

test("a fresh date moves every pack, the frozen one too, onto that day", () => {
  const r = row([
    { qty: 200, goodUntil: "2026-11-14" },
    { qty: 100, goodUntil: null },
  ]);
  assert.deepEqual(keepingChanges(r, "broccoli", { frozen: false, goodUntil: "2026-11-18" }), [
    { item: "broccoli", qty: -200, good_until: "2026-11-14" },
    { item: "broccoli", qty: -100, good_until: null },
    { item: "broccoli", qty: 300, good_until: "2026-11-18" },
  ]);
});

test("nothing changes when it is already so, or nothing is in", () => {
  assert.deepEqual(keepingChanges(row([{ qty: 100, goodUntil: null }]), "broccoli", { frozen: true }), []);
  assert.deepEqual(
    keepingChanges(row([{ qty: 100, goodUntil: TODAY }]), "broccoli", { frozen: false, goodUntil: TODAY }),
    [],
  );
  assert.deepEqual(keepingChanges(undefined, "broccoli", { frozen: true }), []);
});

test("a date runs from today to a pack bought today's life, and only fresh food has one", () => {
  // Broccoli keeps 5 days.
  assert.equal(latestFresh("broccoli", TODAY), "2026-11-21");
  assert.equal(keepingProblem("broccoli", { frozen: false, goodUntil: "2026-11-21" }, TODAY), null);
  assert.equal(keepingProblem("broccoli", { frozen: false, goodUntil: TODAY }, TODAY), null);
  assert.match(keepingProblem("broccoli", { frozen: false, goodUntil: "2026-11-15" }, TODAY)!, /today or later/);
  assert.match(keepingProblem("broccoli", { frozen: false, goodUntil: "2026-11-22" }, TODAY)!, /'2026-11-21'/);
  assert.equal(keepingProblem("broccoli", { frozen: true }, TODAY), null);
  assert.match(keepingProblem("not-a-food", { frozen: true }, TODAY)!, /Unknown/);
});

test("the sheet starts as the food is: frozen, its soonest good date, or today when all is past", () => {
  assert.deepEqual(keepingNow(row([{ qty: 100, goodUntil: null }]), "broccoli", TODAY), {
    frozen: true,
    goodUntil: "2026-11-17",
    defrosted: "2026-11-17",
    latest: "2026-11-21",
  });
  assert.equal(
    keepingNow(
      row([
        { qty: 100, goodUntil: "2026-11-14" },
        { qty: 100, goodUntil: "2026-11-19" },
      ]),
      "broccoli",
      TODAY,
    )?.goodUntil,
    "2026-11-19",
  );
  assert.equal(keepingNow(row([{ qty: 100, goodUntil: "2026-11-14" }]), "broccoli", TODAY)?.goodUntil, TODAY);
  assert.equal(keepingNow(row([]), "broccoli", TODAY), null);
});
