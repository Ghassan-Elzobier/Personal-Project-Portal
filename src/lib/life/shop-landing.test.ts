import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_RULES } from "./allergens.ts";
import {
  buildList,
  delivery,
  goodPart,
  landShop,
  packsOf,
  undoOf,
  undoShop,
  type Need,
  type StockChange,
  type StockRow,
} from "./shopping.ts";

// A shop lands in the kitchen: a fresh pack replaces a remainder already past its
// date, and goes in beside one still good, each with its own date, instead of
// topping it up and giving it the new pack's date. Undo puts the kitchen back
// exactly as it was, dates and all.

/** `life_stock` as the database runs it (supabase/migrations/20261206123000_life_kitchen_packs.sql). */
function apply(stock: StockRow[], changes: StockChange[], mode: "add" | "set"): StockRow[] {
  const rows = new Map(
    stock.map((r) => [
      r.item,
      { status: r.status, packs: new Map(packsOf(r).map((p) => [p.goodUntil, p.qty] as const)) },
    ]),
  );
  for (const c of changes) {
    const row = rows.get(c.item) ?? { status: null, packs: new Map<string | null, number>() };
    rows.set(c.item, row);
    const move = (d: string | null, q: number) => {
      const v = (row.packs.get(d) ?? 0) + q;
      if (v > 0) row.packs.set(d, v);
      else row.packs.delete(d);
    };
    const soonest = () =>
      [...row.packs.keys()].sort((a, b) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a.localeCompare(b)));
    const total = () => [...row.packs.values()].reduce((t, q) => t + q, 0);
    if ("status" in c) row.status = c.status ?? null;
    const until = c.good_until || null;
    if (c.qty !== undefined) {
      if (mode === "set") {
        const d = "good_until" in c ? until : (soonest().find((x) => x !== null) ?? null);
        row.packs.clear();
        move(d, Math.max(0, c.qty));
      } else if ("good_until" in c) move(until, c.qty);
      else if (c.qty >= 0) move(soonest().at(-1) ?? null, c.qty);
      else {
        let left = -c.qty;
        for (const d of soonest()) {
          const take = Math.min(row.packs.get(d)!, left);
          move(d, -take);
          left -= take;
        }
      }
    } else if ("good_until" in c) {
      const all = total();
      row.packs.clear();
      move(until, all);
    }
  }
  return [...rows].map(([item, r]) => {
    const packs = soonestFirst([...r.packs].map(([goodUntil, qty]) => ({ qty, goodUntil })));
    const base = {
      item,
      qty: packs.reduce((t, p) => t + p.qty, 0),
      status: r.status,
      goodUntil: packs[0]?.goodUntil ?? null,
    };
    return packs.length > 1 ? { ...base, packs } : base;
  });
}

const soonestFirst = <T extends { goodUntil: string | null }>(xs: T[]) =>
  [...xs].sort((a, b) =>
    a.goodUntil === b.goodUntil ? 0 : !a.goodUntil ? 1 : !b.goodUntil ? -1 : a.goodUntil.localeCompare(b.goodUntil),
  );

const DAY = "2026-11-16";
const need = (item: string, qty: number): Need => ({ item, qty, firstUse: "2026-11-17", uses: ["x"] });
const before: StockRow[] = [
  { item: "chicken-thigh", qty: 300, status: null, goodUntil: "2026-11-14" },
  { item: "milk", qty: 500, status: null, goodUntil: "2026-11-25" },
  { item: "olive-oil", qty: 0, status: "low", goodUntil: null },
];
const lines = buildList(
  [need("chicken-thigh", 1200), need("milk", 2000), need("olive-oil", 30)],
  before,
  [],
  NO_RULES,
  DAY,
);
const changes = delivery(
  lines,
  lines.map((l) => l.item.key),
  DAY,
);
const landed = landShop(changes, before, DAY);
const after = apply(before, landed.add, "add");
const rowOf = (rows: StockRow[], item: string) => rows.find((r) => r.item === item)!;
const sorted = (rows: StockRow[]) => [...rows].sort((a, b) => a.item.localeCompare(b.item));

test("a fresh pack replaces a remainder past its date, and goes in beside one still good", () => {
  const chicken = lines.find((l) => l.item.key === "chicken-thigh")!;
  const milk = changes.find((c) => c.item === "milk")!;
  assert.deepEqual(landed.dropped, [{ item: "chicken-thigh", qty: 300, goodUntil: "2026-11-14" }]);
  // The 300 g gone off is not carried into the new pack's date.
  assert.deepEqual(packsOf(rowOf(after, "chicken-thigh")), [{ qty: chicken.packs * 1000, goodUntil: "2026-11-19" }]);
  assert.equal(goodPart(rowOf(after, "chicken-thigh"), DAY)?.qty, chicken.packs * 1000);
  // Milk still in date keeps its date beside the new pack's.
  assert.deepEqual(packsOf(rowOf(after, "milk")), [
    { qty: milk.add, goodUntil: "2026-11-23" },
    { qty: 500, goodUntil: "2026-11-25" },
  ]);
  assert.equal(rowOf(after, "olive-oil").status, "have");
});

test("Undo puts the kitchen back exactly: amounts, staples and every date", () => {
  const { added, restore } = undoOf(changes, before);
  const back = apply(after, undoShop({ added, restore, dropped: landed.dropped }), "add");
  assert.deepEqual(sorted(back), sorted(before));
});

test("a shop landed before packs kept their own dates still undoes exactly", () => {
  // Landed as one amount per item: the remainder past its date dropped, the rest topped up and re-dated.
  const chicken = changes.find((c) => c.item === "chicken-thigh")!;
  const milk = changes.find((c) => c.item === "milk")!;
  const landedThen: StockRow[] = [
    { item: "chicken-thigh", qty: chicken.add, status: null, goodUntil: chicken.goodUntil },
    { item: "milk", qty: 500 + milk.add, status: null, goodUntil: milk.goodUntil },
    { item: "olive-oil", qty: 0, status: "have", goodUntil: null },
  ];
  const { added, restore } = undoOf(
    changes.map((c) => ({ item: c.item, add: c.add, status: c.status })),
    before,
  );
  const undo = undoShop({
    added,
    restore,
    dropped: [{ item: "chicken-thigh", qty: 300, goodUntil: "2026-11-14" }],
    dates: [
      { item: "chicken-thigh", goodUntil: "2026-11-14" },
      { item: "milk", goodUntil: "2026-11-25" },
    ],
  });
  assert.deepEqual(sorted(apply(landedThen, undo, "add")), sorted(before));
});

test("a shop that adds nothing changes only the staple, and replaces nothing", () => {
  assert.deepEqual(landShop([{ item: "olive-oil", add: 0, status: "have", goodUntil: null }], before, DAY), {
    add: [{ item: "olive-oil", status: "have" }],
    dropped: [],
  });
  assert.deepEqual(undoShop({}), []);
});
