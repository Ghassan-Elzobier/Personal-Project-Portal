// Whole packs of meat: when the week's cooks nearly finish a pack, they take all of it.
//
// A dish that needs 600 g of chicken from a 640 g pack would leave 40 g, too little to
// cook with. `roundToPacks` (combo.ts) finishes a pack by growing the whole dish, which
// can't be done when the rest of the dish would need another pack of something. Meat
// can grow alone: a few grams more chicken needs no more cream. So the cooks that use
// the pack share what it would leave, up to the same 15%, and everything that reads a
// cook's amounts (the shopping list, the recipe, the cupboard) counts it (`Cook.meat`).
// Pure, so it is tested.

import { ROUND_MAX, type Kitchen } from "./combo.ts";
import { INGREDIENTS } from "./ingredients.ts";
import { assign, type Cook, type WeekPlan } from "./planner.ts";
import { recipe } from "./recipes.ts";
import { buildList, fromKitchen, linesFor, splitTrips, weekNeeds, type Need, type Use } from "./shopping.ts";

const isMeat = (item: string) => INGREDIENTS.get(item)?.aisle === "Meat & fish";

const why = (item: string) => `Extra ${(INGREDIENTS.get(item)?.name ?? item).toLowerCase()} to finish the pack`;
const isMeatWhy = (w: string) => w.startsWith("Extra ") && w.endsWith(" to finish the pack");

/** A cook at the recipe's own amount of meat, without the reason that went with more. */
function withoutMeat(c: Cook): Cook {
  const { meat: _old, ...rest } = c;
  const kept = rest.why?.filter((w) => !isMeatWhy(w));
  if (kept?.length) rest.why = kept;
  else delete rest.why;
  return rest;
}

/** Uses that draw on the same packs, and what those packs leave. */
type Left = { item: string; uses: Use[]; spare: number };

/** What the meat still to cook leaves over, shop by shop and in the kitchen, and what its packs cost. */
function meatLeft(plan: WeekPlan, k: Kitchen, cooked: Set<string>): { left: Left[]; pence: number } {
  const placed = assign(plan, k.routine, k.batches, k.kcal);
  const needs = weekNeeds(plan, placed, { cooked, from: plan.createdOn }).filter((n) => isMeat(n.item));
  const usesOf = (n: Need | undefined) => n?.at ?? [];
  const left: Left[] = [];
  let pence = 0;
  const list = (of: Need[], stock: Kitchen["stock"]) => {
    for (const l of buildList(of, stock, k.products, k.rules, null)) {
      pence += l.pence;
      left.push({ item: l.item.key, uses: usesOf(of.find((n) => n.item === l.item.key)), spare: l.spare });
    }
  };
  const open = plan.mode === "fresh" ? (plan.trips ?? []).filter((t) => !t.doneOn) : [];
  if (!open.length) {
    list(needs, k.stock);
    return { left, pence };
  }
  const split = splitTrips(needs, open, k.stock, k.products);
  for (const t of split.trips) list(t.needs, []);
  // Meat the kitchen has enough of is on no shop's list.
  for (const n of needs.filter((x) => split.covered.includes(x.item)))
    left.push({
      item: n.item,
      uses: usesOf(n),
      spare: fromKitchen(
        n,
        k.stock.find((x) => x.item === n.item),
      ).over,
    });
  return { left, pence };
}

/**
 * The plan with its cooks still to come taking the whole pack of meat when they nearly
 * finish it. Worked out afresh from a sized plan (`sizeCooks`), so it can run after
 * every change, before or after the shop. Cooks in `cooked` stay as they were cooked.
 * With a dish already grown (`Cook.round`), its meat still grows by 15% at most in all.
 * Never adds a pack.
 */
export function finishMeat(plan: WeekPlan, k: Kitchen, cooked: Set<string> = new Set()): WeekPlan {
  let out: WeekPlan = { ...plan, cooks: plan.cooks.map((c) => (cooked.has(c.id) ? c : withoutMeat(c))) };
  const before = meatLeft(out, k, cooked);
  for (const { item, uses, spare } of before.left) {
    if (spare <= 1e-6) continue;
    const group = out.cooks.filter(
      (c) =>
        !cooked.has(c.id) &&
        !c.meat?.[item] &&
        uses.some((u) => u.date === c.date && u.time === c.start && u.use === recipe(c.recipe)?.name),
    );
    const used = group
      .flatMap((c) => linesFor(recipe(c.recipe)!, c.portions, c.scale))
      .reduce((t, l) => t + (l.item === item ? l.qty : 0), 0);
    if (used <= 0) continue;
    const more = 1 + spare / used;
    if (group.some((c) => more * (c.round ?? 1) > ROUND_MAX)) continue;
    const ids = new Set(group.map((c) => c.id));
    const grown: WeekPlan = {
      ...out,
      cooks: out.cooks.map((c) =>
        ids.has(c.id) ? { ...c, meat: { ...c.meat, [item]: more }, why: [why(item), ...(c.why ?? [])].slice(0, 2) } : c,
      ),
    };
    if (meatLeft(grown, k, cooked).pence <= before.pence) out = grown;
  }
  return out;
}
