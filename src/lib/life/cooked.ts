// Eating a meal from a planned cook means the cook happened. These say which
// cooks a meal or a run of meals comes from that aren't logged yet, which meals
// were eaten before their cook was logged (so nothing came out of the fridge),
// and how to tell the owner. Pure, so it is tested.

import type { Placement } from "./planner.ts";
import { goodOn, minus, openedRest, packsOf, withPacks, type Pack, type StockRow } from "./shopping.ts";
import type { MealLog } from "./state.ts";

/** A cook logged because a meal from it was eaten. */
export type CookedNote = { cookId: string; name: string; batch: string; fridge: number; freezer: number };

/** Planned cooks these meals come from that aren't logged yet, each once. */
export function cooksToLog(placements: Placement[]): string[] {
  return [...new Set(placements.filter((p) => p.source === "cook" && p.cookId && !p.batchGid).map((p) => p.cookId!))];
}

/**
 * Meals from this cook logged as eaten while it wasn't logged, so no portion came
 * out of a batch. Read after the cook is logged, each now has the batch it ate from.
 */
export function eatenBeforeCooked(
  placements: Placement[],
  meals: MealLog[],
  cookId: string,
): { placement: Placement; meal: MealLog }[] {
  return placements.flatMap((placement) => {
    if (placement.cookId !== cookId || !placement.batchGid) return [];
    const meal = meals.find((m) => m.day === placement.date && m.slot === placement.slot);
    return meal && meal.status === "eaten" && !meal.batchGid ? [{ placement, meal }] : [];
  });
}

/**
 * What a cook takes from the cupboard: what it uses, as far as the cupboard has it.
 * The database never takes stock below nothing, and the batch keeps this list to put
 * back on Undo, so it must be what really came out, or Undo adds food that wasn't there.
 * A row with its packs listed gives from the pack that goes off first among those
 * still good on the day (`on`), then the next, each amount naming its pack so Undo
 * puts it back there; food past its date is left where it is.
 *
 * A take that opens a pack of food that keeps less long once opened moves the rest of
 * that pack onto its sooner date (`openedRest`), the day of the take plus its opened
 * life: two more amounts, onto the pack it came from and (negative) off the new date,
 * so taking moves it and Undo moves it back. The freeze prompt and the waste costing
 * then go by that day.
 */
export function takenFromStock(
  uses: { item: string; qty: number }[],
  stock: { item: string; qty: number; goodUntil?: string | null; packs?: Pack[] }[],
  on?: string,
): { item: string; qty: number; good_until?: string | null }[] {
  const rowOf = new Map(stock.map((s) => [s.item, s]));
  const left = new Map<string, Pack[]>();
  const out: { item: string; qty: number; good_until?: string | null }[] = [];
  for (const u of uses) {
    const row = rowOf.get(u.item);
    if (!row?.packs) {
      const have = Math.max(0, row?.qty ?? 0);
      const qty = Math.round(Math.min(u.qty, have) * 10) / 10;
      if (qty > 0) out.push({ item: u.item, qty });
      continue;
    }
    if (!left.has(u.item))
      left.set(
        u.item,
        packsOf({ qty: row.qty, goodUntil: row.goodUntil ?? null, packs: row.packs })
          .filter((p) => !on || goodOn(p, on))
          .map((p) => ({ ...p })),
      );
    let want = u.qty;
    const packs = left.get(u.item)!;
    const opened: Pack[] = [];
    for (const p of packs) {
      if (want <= 1e-9) break;
      const qty = Math.min(p.qty, Math.round(Math.min(p.qty, want) * 10) / 10);
      if (!(qty > 0)) continue;
      p.qty -= qty;
      want -= qty;
      out.push({ item: u.item, qty, good_until: p.goodUntil });
      opened.push(p);
    }
    for (const p of opened) {
      const o = on ? openedRest(u.item, p, on) : null;
      if (!o) continue;
      out.push(
        { item: u.item, qty: o.qty, good_until: p.goodUntil },
        { item: u.item, qty: -o.qty, good_until: o.goodUntil },
      );
      p.qty -= o.qty;
      packs.push(o);
    }
    if (opened.length) left.set(u.item, packsOf({ qty: 0, goodUntil: null, packs }));
  }
  return out;
}

/** The kitchen once these amounts are out: each from the pack it names, or the first to go off. */
export function afterTaking(stock: StockRow[], taken: { item: string; qty: number; good_until?: string | null }[]) {
  const rows = new Map(stock.map((r) => [r.item, r]));
  for (const t of taken) {
    const row = rows.get(t.item);
    if (!row) continue;
    if (!("good_until" in t)) {
      rows.set(t.item, minus(row, t.qty));
      continue;
    }
    const until = t.good_until ?? null;
    const packs = packsOf(row);
    // A negative amount (an opened rest moved onto its sooner date) makes its pack if need be.
    const all = packs.some((p) => p.goodUntil === until) ? packs : [...packs, { qty: 0, goodUntil: until }];
    rows.set(
      t.item,
      withPacks(
        row,
        all.map((p) => (p.goodUntil === until ? { ...p, qty: Math.max(0, p.qty - t.qty) } : p)),
      ),
    );
  }
  return [...rows.values()];
}

/**
 * A message after logging, with word that next week is planning itself when that
 * cook was this week's last (`planningNext` in the operation's answer).
 */
export function withNextWeek(message: string, answer: unknown): string {
  const planning = typeof answer === "object" && answer !== null && "planningNext" in answer && answer.planningNext;
  return planning ? `${message} That was this week's last cook, so next week is planning itself.` : message;
}

/** "Logged the cook too: Bolognese, 3 in the fridge and 2 in the freezer." */
export function cookedNote(cooked: CookedNote[]): string | null {
  if (!cooked.length) return null;
  const where = (c: CookedNote) =>
    [c.fridge && `${c.fridge} in the fridge`, c.freezer && `${c.freezer} in the freezer`].filter(Boolean).join(" and ");
  if (cooked.length === 1) return `Logged the cook too: ${cooked[0].name}, ${where(cooked[0])}.`;
  return `Logged ${cooked.length} cooks too: ${cooked.map((c) => `${c.name} (${where(c)})`).join("; ")}.`;
}
