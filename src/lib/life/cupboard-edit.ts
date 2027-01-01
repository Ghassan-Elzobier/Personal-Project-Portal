// The cupboard corrected from what the owner says is there ("no onions, 200 g of
// butter, the milk is new"), for Claude's update_cupboard. Each edit names one
// ingredient and becomes changes to its packs, or a reason it can't be saved in
// words Claude can act on. Same rules as the Cupboard's Edit sheet (keeping.ts),
// plus two the sheet has no need of: fresh food that came in must say how it is
// kept, since an undated pack of it counts as frozen, and a tin opened by a cook
// can be put back to sealed. Pure, so it is tested.

import { addDays, isDay } from "../dates/week.ts";
import { INGREDIENTS, type Ingredient, type Unit } from "./ingredients.ts";
import { keepingProblem } from "./keeping.ts";
import { goodOn, isFrozen, leftChanges, packsOf, type StockChange, type StockRow } from "./shopping.ts";
import { markByHand } from "./staples-count.ts";

export type CupboardEdit = {
  /** An ingredient's name as get_kitchen gives it, or its key. */
  item: string;
  /** How much is left in all, in `unit`. */
  amount?: number;
  unit?: Unit;
  /** The last day it is good; null for cupboard food that is sealed, so has no date. */
  goodUntil?: string | null;
  frozen?: boolean;
  /** Staples only. */
  status?: "have" | "low" | "out";
};

type Planned = { item: string; changes: StockChange[] };
type Problem = { problem: string };

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The ingredient called `said` (its name or key, whatever the case), or the names close to it. */
export function findIngredient(said: string): { item: Ingredient } | { close: string[] } {
  const want = plain(said);
  const all = [...INGREDIENTS.values()];
  const item = all.find((i) => plain(i.key) === want || plain(i.name) === want);
  if (item) return { item };
  // A plural or a word of the name: "lemon", "rice", "tinned tomatoes".
  const words = want
    .split(" ")
    .filter((w) => w.length > 2)
    .map((w) => w.replace(/(es|s)$/, ""));
  const close = all.filter((i) => words.some((w) => plain(`${i.name} ${i.key}`).includes(w)));
  return { close: close.slice(0, 8).map((i) => i.name) };
}

const counted = (i: Ingredient) =>
  i.unit === "each" ? (i.bulb ? "each (cloves, not bulbs)" : "each (a count)") : i.unit;

/** Why this day can't be the one cupboard food is good until, or null: only an opened tin or jar has one. */
function openedProblem(i: Ingredient, until: string, today: string): string | null {
  if (i.opened === undefined) return "it keeps in the cupboard, so it has no date: leave good_until out.";
  const latest = addDays(today, i.opened);
  if (isDay(until) && until >= today && until <= latest) return null;
  return `opened, it keeps ${i.opened} days, so good_until is from ${today} to ${latest}, or null when it is sealed.`;
}

/** One staple marked have, low or out, stopping its count when that no longer says what is there. */
function stapleEdit(i: Ingredient, row: StockRow | undefined, e: CupboardEdit): Planned | Problem {
  if (!e.status || e.amount !== undefined || e.goodUntil !== undefined || e.frozen !== undefined)
    return { problem: `${i.name} is a staple, so give only its status: in, low or out.` };
  const stops = markByHand(row, i.key, e.status).qty === 0;
  return { item: i.key, changes: [{ item: i.key, status: e.status }, ...(stops ? leftChanges(row, i.key, 0) : [])] };
}

/** The changes, as `add` changes each naming its pack, that make the kitchen what one edit says. */
export function cupboardEdit(stock: StockRow[], e: CupboardEdit, today: string): Planned | Problem {
  const found = findIngredient(e.item);
  if ("close" in found) {
    const close = found.close.length ? ` Close to it: ${found.close.join("; ")}.` : "";
    return { problem: `'${e.item}' is not an ingredient the portal knows.${close}` };
  }
  const i = found.item;
  const row = stock.find((r) => r.item === i.key);
  if (i.staple) return stapleEdit(i, row, e);
  const no = (why: string): Problem => ({ problem: `${i.name}: ${why}` });
  if (e.status) return no("it is counted by amount, not in, low or out. Give amount and unit.");

  const packs = packsOf(row);
  const total = packs.reduce((t, p) => t + p.qty, 0);
  const dated = e.goodUntil !== undefined;
  if (e.amount === undefined && !dated && !e.frozen) return no("say what to change: amount, good_until or frozen.");
  if (e.amount !== undefined && e.amount > 0 && e.unit !== i.unit) return no(`give its amount in ${counted(i)}.`);
  const qty = Math.round((e.amount ?? total) * 100) / 100;
  if (qty <= 0) {
    if (e.amount === undefined) return no("there is none in the cupboard yet. Give amount too.");
    return { item: i.key, changes: leftChanges(row, i.key, 0) };
  }

  if (e.frozen && dated) return no("give good_until for the fridge or frozen for the freezer, not both.");
  if (!dated && !e.frozen) {
    if (i.keeps !== undefined && qty > total + 1e-9)
      return no("that is more than is recorded, so say how it keeps: good_until for the fridge, or frozen: true.");
    return { item: i.key, changes: leftChanges(row, i.key, qty) };
  }
  if (i.keeps !== undefined) {
    if (!e.frozen && e.goodUntil === null) return no("it is fresh, so give the day it is good until, or frozen: true.");
    const problem = keepingProblem(
      i.key,
      e.frozen ? { frozen: true } : { frozen: false, goodUntil: e.goodUntil! },
      today,
    );
    if (problem) return no(problem);
  } else if (e.frozen) return no("it is not fresh food, so it has no freezer to go in.");
  else if (e.goodUntil !== null) {
    const problem = openedProblem(i, e.goodUntil!, today);
    if (problem) return no(problem);
  }

  // All of it is now kept one way: every pack comes out and one goes in.
  const to = e.frozen ? null : e.goodUntil!;
  return {
    item: i.key,
    changes: [
      ...packs.map((p) => ({ item: i.key, qty: -p.qty, good_until: p.goodUntil })),
      { item: i.key, qty, good_until: to },
    ],
  };
}

/** Every edit's changes together, or every problem: one bad edit saves none of them. */
export function cupboardEdits(
  stock: StockRow[],
  edits: CupboardEdit[],
  today: string,
): { items: string[]; changes: StockChange[] } | { problems: string[] } {
  const planned = edits.map((e) => cupboardEdit(stock, e, today));
  const problems = planned.flatMap((p) => ("problem" in p ? [p.problem] : []));
  const good = planned.flatMap((p) => ("problem" in p ? [] : [p]));
  const items = good.map((p) => p.item);
  for (const twice of new Set(items.filter((x, n) => items.indexOf(x) !== n)))
    problems.push(`${INGREDIENTS.get(twice)!.name} is given twice. Give each item once, with what is left in all.`);
  return problems.length ? { problems } : { items, changes: good.flatMap((p) => p.changes) };
}

/** What the kitchen holds of an ingredient, exact, so an edit can be checked and taken back. */
export function heldNow(stock: StockRow[], item: string, today: string) {
  const i = INGREDIENTS.get(item)!;
  const row = stock.find((r) => r.item === item);
  if (i.staple) return { status: row?.status === "have" ? "in" : (row?.status ?? "not marked") };
  const packs = packsOf(row);
  return {
    amount: Math.round(packs.reduce((t, p) => t + p.qty, 0) * 100) / 100,
    unit: i.unit,
    packs: packs.map((p) => ({
      amount: p.qty,
      ...(isFrozen(item, p) ? { frozen: true } : { good_until: p.goodUntil }),
      ...(goodOn(p, today) ? {} : { past_date: true }),
    })),
  };
}
