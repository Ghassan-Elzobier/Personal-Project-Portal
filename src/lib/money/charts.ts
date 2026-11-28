// What the Money page's charts draw: the budget without the goals the owner left out of
// them, and where the pay goes. Pure, so it is tested.
//
// Leaving a goal out is a what-if for the charts alone: the forecast, the pace and
// least-a-week lines and the pay pie redraw as if the goal didn't exist (no payday share
// to it, no cost for a regular cost, and the bill a regular cost replaces counts again).
// The payday plan, This week, Today, the engine and Claude still count it.
//
// The pie adds up the share-out of every payday in the period (shareOut, through walk):
// the bills and other costs, the weekly spending, the goals, and what's left. Costs go
// under their Money category, a regular cost under its goal's category, and saving and
// put-by goals under Saving; any cost or goal at OWN_SLICE of the pay or more is a slice
// of its own. Small groups fold into Other, and so do the smallest past MAX_SLICES.

import { addDays } from "../dates/week.ts";
import { costsIn } from "./allocate.ts";
import { cyclePayday, nextPayday, sharedOut, type BudgetData, type Goal } from "./budget.ts";
import type { Day } from "./forecast.ts";
import { walk } from "./moves.ts";

/**
 * The goals the owner can leave out of the charts: the active saving, put-by and
 * regular-cost goals, in order. Debts aren't, because what's owed is always paid.
 */
export function chartGoals(data: BudgetData): Goal[] {
  return (data.goals ?? [])
    .filter((g) => g.status === "active" && g.kind !== "debt")
    .sort((a, b) => a.position - b.position || a.id - b.id);
}

/**
 * The budget as read, without the goals left out of the charts: their payday shares go,
 * and a regular cost's bill with them (the real one Money adopted, too), so the bill it
 * replaces counts again. Run it before withOngoing, which adds the regular costs' bills.
 */
export function withoutGoals(read: BudgetData, without: readonly number[]): BudgetData {
  const out = new Set(
    chartGoals(read)
      .filter((g) => without.includes(g.id))
      .map((g) => g.id),
  );
  if (!out.size) return read;
  const gone = (read.goals ?? []).filter((g) => out.has(g.id));
  const adopted = new Set(gone.map((g) => g.regular?.billId).filter((id): id is number => typeof id === "number"));
  return {
    ...read,
    goals: (read.goals ?? []).filter((g) => !out.has(g.id)),
    bills: (read.bills ?? []).filter((b) => !adopted.has(b.id)),
  };
}

/** A cost or goal at this share of the pay or more is a slice of its own. */
export const OWN_SLICE = 0.05;
/** A group under this share of the pay folds into Other. */
export const FOLD_UNDER = 0.02;
/** The most slices the pie has; past it, the smallest fold into Other. */
export const MAX_SLICES = 8;

/** What a share of the pay goes on: costs, weekly spending, goals, or nothing yet. */
export type Bucket = "costs" | "weekly" | "goals" | "left";

export type SliceItem = { name: string; pence: number; monthlyPence: number };

export type Slice = {
  key: string;
  name: string;
  bucket: Bucket | "mixed";
  pence: number;
  /** Whole percentages of the pie, adding up to 100. */
  percent: number;
  monthlyPence: number;
  /** What a grouped slice holds, largest first; empty for a slice of one cost or goal. */
  items: SliceItem[];
};

export type PayPie = {
  /** Largest first. */
  slices: Slice[];
  /** The pay that comes in over the period. */
  payPence: number;
  /** What the share-out sends out: costs, weekly spending and goals. */
  outPence: number;
  /** How much more goes out than the pay brings in (the slices are then shares of what goes out). */
  overPence: number;
  /** The months the paydays cover (one a payday), for the averages. */
  months: number;
  /** The share on costs, on weekly spending, to goals and left, adding up to 100. */
  words: Record<Bucket, number>;
};

type Item = { key: string; name: string; group: string; bucket: Bucket; pence: number };

/** Whole percentages of `parts` (of their sum) that add up to 100: the largest remainders round up. */
export function wholePercents(parts: number[]): number[] {
  const total = parts.reduce((s, p) => s + p, 0);
  if (total <= 0) return parts.map(() => 0);
  const raw = parts.map((p) => (p / total) * 100);
  const out = raw.map(Math.floor);
  let short = 100 - out.reduce((s, p) => s + p, 0);
  const order = raw.map((r, i) => ({ i, rest: r - Math.floor(r) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (short <= 0) break;
    out[i] += 1;
    short -= 1;
  }
  return out;
}

/** The paydays of the period: the next pay still to come, and each after it within `days` from today. */
function paydaysIn(data: BudgetData, today: string, days: number): string[] {
  const end = addDays(today, days - 1);
  const out: string[] = [];
  for (let p = cyclePayday(data, today); p <= end; p = nextPayday(p, data.paydayRule, data.firstPayday)) out.push(p);
  return out;
}

/**
 * Where the pay of the next `days` goes, each payday shared out as the plan shares it.
 * Null with no pay planned in the period.
 */
export function payPie(data: BudgetData, today: string, days: number): PayPie | null {
  const plans = walk(data, paydaysIn(data, today, days)).plans.filter((p) => p !== null);
  if (!plans.length) return null;
  const goals = (data.goals ?? [])
    .filter((g) => g.status === "active" && sharedOut(g))
    .sort((a, b) => a.position - b.position || a.id - b.id);
  const categoryName = (key: string | null) => data.categories.find((c) => c.key === key)?.name ?? null;
  const debts = categoryName("debts") ?? "Debt repayments";
  // A regular cost's made-up bill is named after its goal, and grouped by the goal's category.
  const regular = new Map((data.goals ?? []).filter((g) => g.kind === "recurring").map((g) => [`goal-${g.id}`, g]));

  const items = new Map<string, Item>();
  const add = (item: Omit<Item, "pence">, pence: number) => {
    if (pence <= 0) return;
    const had = items.get(item.key);
    items.set(item.key, { ...item, pence: (had?.pence ?? 0) + pence });
  };
  let pay = 0;
  let out = 0;
  // Pay comes monthly, so each payday's share-out is a month's.
  const months = plans.length;
  for (const plan of plans) {
    pay += plan.pay;
    let costs = 0;
    for (const c of costsIn(data, plan.from, plan.to, goals)) {
      costs += c.pence;
      const goal = c.kind === "bill" ? regular.get(c.key) : undefined;
      if (goal)
        add(
          {
            key: `goal:${goal.id}`,
            name: goal.name,
            group: categoryName(goal.category) ?? "Regular costs",
            bucket: "costs",
          },
          c.pence,
        );
      else if (c.kind === "debt") add({ key: `debt:${c.key}`, name: c.name, group: debts, bucket: "costs" }, c.pence);
      else
        add(
          {
            key: `${c.kind}:${c.key}`,
            name: c.name,
            group: categoryName(c.category) ?? "Other bills",
            bucket: "costs",
          },
          c.pence,
        );
    }
    let shared = 0;
    for (const s of plan.shares) {
      shared += s.pence;
      add(
        s.kind === "debt"
          ? { key: `goal:${s.id}`, name: `${s.name}, extra`, group: debts, bucket: "goals" }
          : { key: `goal:${s.id}`, name: s.name, group: "Saving", bucket: "goals" },
        s.pence,
      );
    }
    // The weeks get the floor when the pay falls short of it, else what the goals and what's left don't.
    const weekly = plan.short ? plan.floor : Math.max(0, plan.pay - costs - shared - plan.surplus);
    add({ key: "weekly", name: "Weekly spending", group: "", bucket: "weekly" }, weekly);
    out += costs + shared + weekly;
  }
  const over = Math.max(0, Math.round(out - pay));
  if (!over) add({ key: "left", name: "Left over", group: "", bucket: "left" }, pay - out);
  const total = over ? out : pay;
  const monthly = (pence: number) => Math.round(pence / months);

  // Slices: weekly spending and what's left always stand alone; any cost or goal at
  // OWN_SLICE or more has its own; the rest go by group, and small groups fold into Other.
  type Draft = { key: string; name: string; bucket: Slice["bucket"]; pence: number; items: Item[]; fixed: boolean };
  const drafts: Draft[] = [];
  const groups = new Map<string, Draft>();
  for (const it of items.values()) {
    if (it.bucket === "weekly" || it.bucket === "left" || it.pence >= OWN_SLICE * total) {
      drafts.push({ key: it.key, name: it.name, bucket: it.bucket, pence: it.pence, items: [], fixed: !it.group });
      continue;
    }
    const g = groups.get(it.group) ?? {
      key: `group:${it.group}`,
      name: it.group,
      bucket: it.bucket,
      pence: 0,
      items: [],
      fixed: false,
    };
    g.pence += it.pence;
    g.items.push(it);
    if (g.bucket !== it.bucket) g.bucket = "mixed";
    groups.set(it.group, g);
  }
  const other: Draft = { key: "other", name: "Other", bucket: "costs", pence: 0, items: [], fixed: false };
  const fold = (d: Draft) => {
    other.pence += d.pence;
    other.items.push(
      ...(d.items.length
        ? d.items
        : [{ key: d.key, name: d.name, group: "", bucket: "costs" as const, pence: d.pence }]),
    );
    if (d.bucket !== other.bucket) other.bucket = other.pence === d.pence ? d.bucket : "mixed";
  };
  for (const g of groups.values()) {
    if (g.pence < FOLD_UNDER * total) fold(g);
    else drafts.push(g);
  }
  drafts.sort((a, b) => b.pence - a.pence || a.name.localeCompare(b.name));
  while (drafts.length + (other.pence > 0 ? 1 : 0) > MAX_SLICES) {
    const i = drafts.findLastIndex((d) => !d.fixed);
    if (i < 0) break;
    fold(drafts.splice(i, 1)[0]);
  }
  if (other.pence > 0) drafts.push(other);
  drafts.sort((a, b) => b.pence - a.pence || a.name.localeCompare(b.name));

  const percents = wholePercents(drafts.map((d) => d.pence));
  const slices: Slice[] = drafts.map((d, i) => ({
    key: d.key,
    name: d.name,
    bucket: d.bucket,
    pence: Math.round(d.pence),
    percent: percents[i],
    monthlyPence: monthly(d.pence),
    items: d.items
      .sort((a, b) => b.pence - a.pence || a.name.localeCompare(b.name))
      .map((it) => ({ name: it.name, pence: Math.round(it.pence), monthlyPence: monthly(it.pence) })),
  }));
  const buckets: Bucket[] = ["costs", "weekly", "goals", "left"];
  const byBucket = buckets.map((b) =>
    [...items.values()].filter((it) => it.bucket === b).reduce((s, it) => s + it.pence, 0),
  );
  const words = wholePercents(byBucket);
  return {
    slices,
    payPence: Math.round(pay),
    outPence: Math.round(out),
    overPence: over,
    months,
    words: { costs: words[0], weekly: words[1], goals: words[2], left: words[3] },
  };
}

/**
 * The pay of a forecast's paydays as steps, for a short line over a year: the first
 * payday's pay, then each payday the pay changes on. A payday with no pay planned is 0.
 */
export function payChanges(paydays: Day[]): Day[] {
  return paydays.filter((p, i) => i === 0 || p.pence !== paydays[i - 1].pence);
}
