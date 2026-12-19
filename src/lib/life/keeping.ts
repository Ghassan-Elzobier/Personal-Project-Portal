// How fresh food is kept, set by hand in the Cupboard's Edit sheet: in the fridge
// good until a day the owner picks, or in the freezer. The kitchen's packs carry
// it (shopping.ts): a dated pack is in the fridge, an undated pack of fresh food is
// frozen (`isFrozen`). Setting it moves every pack of the item to that one state, so
// food past its date that was frozen in time, or is still fresh, counts again.

import { addDays } from "../dates/week.ts";
import { INGREDIENTS } from "./ingredients.ts";
import { packsOf, type StockChange, type StockRow } from "./shopping.ts";

export type Keeping = { frozen: true } | { frozen: false; goodUntil: string };

/** The FSA: once defrosted, eat it within 24 hours. */
export const DEFROSTED_DAYS = 1;

/** The latest day fresh food can be good until on `today`: no later than a pack bought today. */
export function latestFresh(item: string, today: string): string | null {
  const keeps = INGREDIENTS.get(item)?.keeps;
  return keeps === undefined ? null : addDays(today, keeps);
}

/** Why `k` can't be saved for `item` on `today`, or null when it can. */
export function keepingProblem(item: string, k: Keeping, today: string): string | null {
  const i = INGREDIENTS.get(item);
  if (!i) return `Unknown ingredient '${item}'.`;
  if (i.keeps === undefined) return `'${item}' keeps in the cupboard: it has no date to set.`;
  if (k.frozen) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(k.goodUntil)) return "Pick the day it is good until.";
  if (k.goodUntil < today) return "Pick today or later. Food past its date can be marked used up.";
  const latest = latestFresh(item, today)!;
  if (k.goodUntil > latest) return `Fresh, it keeps ${i.keeps} days, so '${latest}' at the latest.`;
  return null;
}

/**
 * The stock changes that put every pack of `item` in the state `k`: each pack not
 * already there comes off its own date and goes onto the frozen pack (no date) or
 * the chosen day. Nothing when there is nothing in, or it is already so.
 */
export function keepingChanges(row: StockRow | undefined, item: string, k: Keeping): StockChange[] {
  const to = k.frozen ? null : k.goodUntil;
  const moving = packsOf(row).filter((p) => p.goodUntil !== to);
  if (!moving.length) return [];
  const total = Math.round(moving.reduce((t, p) => t + p.qty, 0) * 100) / 100;
  return [...moving.map((p) => ({ item, qty: -p.qty, good_until: p.goodUntil })), { item, qty: total, good_until: to }];
}

/**
 * How the Edit sheet starts: frozen when all of it is, else in the fridge until its
 * soonest date still to come (today when every pack is past), and the day food taken
 * out of the freezer is offered, by the FSA's 24 hours.
 */
export function keepingNow(
  row: StockRow | undefined,
  item: string,
  today: string,
): { frozen: boolean; goodUntil: string; defrosted: string; latest: string } | null {
  const latest = latestFresh(item, today);
  const packs = packsOf(row);
  if (latest === null || !packs.length) return null;
  const dated = packs.map((p) => p.goodUntil).filter((d): d is string => d !== null);
  const defrosted = addDays(today, DEFROSTED_DAYS);
  const coming = dated.filter((d) => d >= today && d <= latest);
  return {
    frozen: dated.length === 0,
    goodUntil: dated.length ? (coming[0] ?? today) : defrosted,
    defrosted,
    latest,
  };
}
