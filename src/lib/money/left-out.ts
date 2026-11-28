// Goals the owner left out. On Money the owner can untick a saving, put-by or regular-cost
// goal to see their money without it, and tick it back when they want it. Unticked, it
// is left out of everything that reads the budget: safe-to-spend and This week, the
// weekly amount the autopilot fixes, the payday share-out, the forecast and the charts,
// Today, the engine (nothing set aside for it, no transfer checked) and Claude's view.
//
// One place applies it: withOngoing (ongoing.ts) runs withoutLeftOut first, so every
// reader that counts regular costs leaves the same goals out. The goals go from `goals`
// into `leftOut`, so they can still be listed. A regular cost that replaces a bill takes
// its own bill with it, so the bill it replaces counts again.
//
// Debts can't be left out (what's owed is always paid), and nor can a regular cost once
// it has started: its payments are real. Pure, so it is tested.

import type { BudgetData, Goal } from "./budget.ts";
import { chartGoals, withoutGoals } from "./charts.ts";

/** A regular cost that has started: its bill was found, or its start day has come. */
export function started(g: Goal, today: string): boolean {
  const r = g.regular;
  if (!r) return false;
  return r.billId !== null || (r.startOn !== null && r.startOn <= today);
}

/**
 * The goals the owner can tick in or out, left out or not, in order: the active saving,
 * put-by and regular-cost goals, less the regular costs that have started.
 */
export function tickGoals(data: BudgetData, today: string): Goal[] {
  return chartGoals({ ...data, goals: [...(data.goals ?? []), ...(data.leftOut ?? [])] }).filter(
    (g) => !started(g, today),
  );
}

/** The regular costs that have started, which stay in whatever the tick says. */
export function startedGoals(data: BudgetData, today: string): Goal[] {
  return chartGoals(data).filter((g) => started(g, today));
}

/**
 * The budget without the goals the owner left out, which move to `leftOut`. Run it
 * before the regular costs are added (withOngoing does). Running it twice changes nothing.
 */
export function withoutLeftOut(read: BudgetData, today: string): BudgetData {
  const out = chartGoals(read).filter((g) => g.leftOut && !started(g, today));
  if (!out.length) return read;
  return {
    ...withoutGoals(
      read,
      out.map((g) => g.id),
    ),
    leftOut: [...(read.leftOut ?? []), ...out],
  };
}
