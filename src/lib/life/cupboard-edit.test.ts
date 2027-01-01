import { test } from "node:test";
import assert from "node:assert/strict";
import { cupboardEdit, cupboardEdits, findIngredient, heldNow, type CupboardEdit } from "./cupboard-edit.ts";
import { packsOf, withPacks, type Pack, type StockChange, type StockRow } from "./shopping.ts";

// What the owner says is in the cupboard becomes what it holds: amounts, dates, the
// freezer and staples, all of a list or none of it. Made-up food and days.

const TODAY = "2026-11-16";
const fresh = (item: string, ...packs: [number, string | null][]): StockRow =>
  withPacks(
    { item, qty: 0, status: null, goodUntil: null, packs: [] },
    packs.map(([qty, goodUntil]) => ({ qty, goodUntil })),
  );
const staple = (item: string, status: StockRow["status"], qty = 0): StockRow => ({
  item,
  qty,
  status,
  goodUntil: null,
});

/** The packs after the changes, as the database's `add` makes them: each goes on or comes off its own pack. */
function after(stock: StockRow[], changes: StockChange[], item: string): Pack[] {
  const packs = new Map(packsOf(stock.find((r) => r.item === item)).map((p) => [p.goodUntil, p.qty]));
  for (const c of changes)
    if (c.item === item && c.qty !== undefined) {
      assert.ok("good_until" in c, "each change names its pack");
      packs.set(c.good_until ?? null, (packs.get(c.good_until ?? null) ?? 0) + c.qty);
    }
  return [...packs].map(([goodUntil, qty]) => ({ goodUntil, qty })).filter((p) => p.qty > 0);
}

function edited(stock: StockRow[], e: CupboardEdit): Pack[] {
  const r = cupboardEdit(stock, e, TODAY);
  assert.ok("changes" in r, "problem" in r ? r.problem : "");
  return after(stock, r.changes, r.item);
}

function refused(stock: StockRow[], e: CupboardEdit): string {
  const r = cupboardEdit(stock, e, TODAY);
  assert.ok("problem" in r, "the edit is refused");
  return r.problem;
}

test("none left takes every pack out, whatever its date, and needs no unit", () => {
  const stock = [fresh("butter", [50, "2026-11-10"], [200, "2026-11-30"], [100, null])];
  assert.deepEqual(edited(stock, { item: "Butter", amount: 0 }), []);
});

test("less than recorded comes off the pack that goes off first, and the rest keeps its dates", () => {
  const stock = [fresh("milk", [500, "2026-11-17"], [1000, "2026-11-20"])];
  assert.deepEqual(edited(stock, { item: "milk", amount: 800, unit: "ml" }), [{ goodUntil: "2026-11-20", qty: 800 }]);
});

test("a new pack replaces an old one past its date, and a date on its own moves what is there", () => {
  const stock = [fresh("milk", [1600, "2026-11-10"])];
  assert.deepEqual(edited(stock, { item: "milk", amount: 1200, unit: "ml", goodUntil: "2026-11-22" }), [
    { goodUntil: "2026-11-22", qty: 1200 },
  ]);
  assert.deepEqual(edited(stock, { item: "milk", goodUntil: "2026-11-18" }), [{ goodUntil: "2026-11-18", qty: 1600 }]);
  assert.match(refused(stock, { item: "milk", goodUntil: "2027-11-18" }), /at the latest/);
});

test("frozen puts all of it in the freezer; the freezer and a date together are refused", () => {
  const stock = [fresh("chicken-breast", [300, "2026-11-16"])];
  assert.deepEqual(edited(stock, { item: "chicken-breast", frozen: true }), [{ goodUntil: null, qty: 300 }]);
  assert.match(refused(stock, { item: "chicken-breast", frozen: true, goodUntil: "2026-11-17" }), /not both/);
  assert.match(refused([], { item: "pasta", amount: 500, unit: "g", frozen: true }), /not fresh food/);
});

test("fresh food that came in has to say how it keeps, or it would count as frozen", () => {
  assert.match(refused([], { item: "butter", amount: 200, unit: "g" }), /say how it keeps/);
  assert.match(refused([], { item: "butter", amount: 200, unit: "g", goodUntil: null }), /fresh/);
  assert.match(refused([], { item: "butter", goodUntil: "2026-11-20" }), /Give amount too/);
  assert.deepEqual(edited([], { item: "pasta", amount: 1500, unit: "g" }), [{ goodUntil: null, qty: 1500 }]);
});

test("a tin a cook opened can be put back to sealed, or given the days it keeps opened", () => {
  const stock = [fresh("chopped-tomatoes", [800, "2026-11-09"])];
  assert.deepEqual(edited(stock, { item: "chopped-tomatoes", amount: 800, unit: "g", goodUntil: null }), [
    { goodUntil: null, qty: 800 },
  ]);
  assert.deepEqual(edited(stock, { item: "chopped-tomatoes", amount: 200, unit: "g", goodUntil: "2026-11-18" }), [
    { goodUntil: "2026-11-18", qty: 200 },
  ]);
  assert.match(refused(stock, { item: "chopped-tomatoes", goodUntil: "2026-11-19" }), /opened, it keeps 2 days/);
  assert.match(refused([], { item: "pasta", amount: 1, unit: "g", goodUntil: "2026-11-17" }), /has no date/);
});

test("an amount in the wrong unit is refused, so 2 tins are never 2 g", () => {
  assert.match(refused([], { item: "chopped-tomatoes", amount: 2, unit: "each" }), /in g\./);
  assert.match(refused([], { item: "chopped-tomatoes", amount: 2 }), /in g\./);
  assert.match(refused([], { item: "garlic", amount: 30, unit: "g", goodUntil: "2026-11-20" }), /cloves, not bulbs/);
});

test("a staple takes a status alone, and have or out on a counted one stops its count", () => {
  const stock = [staple("olive-oil", "low", 120), staple("honey", "have")];
  const out = cupboardEdit(stock, { item: "Olive oil", status: "out" }, TODAY);
  assert.deepEqual(out, {
    item: "olive-oil",
    changes: [
      { item: "olive-oil", status: "out" },
      { item: "olive-oil", qty: -120, good_until: null },
    ],
  });
  const low = cupboardEdit(stock, { item: "honey", status: "low" }, TODAY);
  assert.deepEqual(low, { item: "honey", changes: [{ item: "honey", status: "low" }] });
  assert.match(refused(stock, { item: "honey", amount: 100, unit: "g" }), /only its status/);
  assert.match(refused(stock, { item: "pasta", status: "low" }), /by amount/);
});

test("an ingredient is found by name or key whatever the case, and a near miss names what is close", () => {
  for (const said of ["Tomato purée", "tomato puree", "TOMATO-PUREE"]) {
    const r = findIngredient(said);
    assert.ok("item" in r && r.item.key === "tomato-puree", said);
  }
  const miss = refused([], { item: "some rice", amount: 100, unit: "g" });
  assert.match(miss, /Jasmine rice/);
  assert.match(refused([], { item: "zzz", amount: 0 }), /not an ingredient the portal knows\.$/);
});

test("one bad edit in a list saves none of it, and every problem is said", () => {
  const r = cupboardEdits(
    [],
    [
      { item: "pasta", amount: 500, unit: "g" },
      { item: "butter", amount: 200, unit: "g" },
      { item: "zzz", amount: 0 },
    ],
    TODAY,
  );
  assert.ok("problems" in r);
  assert.equal(r.problems.length, 2);
  const twice = cupboardEdits(
    [],
    [
      { item: "pasta", amount: 500, unit: "g" },
      { item: "pasta", amount: 1000, unit: "g" },
    ],
    TODAY,
  );
  assert.ok("problems" in twice);
  assert.match(twice.problems[0], /given twice/);
});

test("what is held reads exact, with each pack's date, the freezer and what is past its date", () => {
  const stock = [fresh("butter", [65, "2026-11-10"], [200, "2026-11-30"], [100, null]), staple("honey", "have")];
  assert.deepEqual(heldNow(stock, "butter", TODAY), {
    amount: 365,
    unit: "g",
    packs: [
      { amount: 65, good_until: "2026-11-10", past_date: true },
      { amount: 200, good_until: "2026-11-30" },
      { amount: 100, frozen: true },
    ],
  });
  assert.deepEqual(heldNow(stock, "honey", TODAY), { status: "in" });
  assert.deepEqual(heldNow(stock, "egg", TODAY), { amount: 0, unit: "each", packs: [] });
});
