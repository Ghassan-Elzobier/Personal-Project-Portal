// A made-up day for the cross-space signals (#359), the day after a made-up payday
// (Mon 30 Nov 2026): a heavy study day beside the gym tomorrow, a planned purchase that
// fits, a subscription due a look, and a new renderer result. Every signal it names fires.

import { budgetView, type BudgetData } from "../money/budget.ts";
import type { Bill } from "../money/recurring.ts";
import type { Block } from "../portal/schedule.ts";
import { snapshot } from "./test-snapshot.ts";
import type { Snapshot } from "./types.ts";

export const CROSS_TODAY = "2026-12-01";
const TOMORROW = "2026-12-02";
export const CROSS_SIGNALS = ["study-gym-overload", "money-payday-purchase", "money-subscriptions", "lab-pmpp-predict"];

const at = (h: number) => h * 60;
const study = (id: string, start: number, end: number): Block => ({
  id: `${id}:${TOMORROW}`,
  source: "asana",
  title: `Example study ${id}`,
  date: TOMORROW,
  start,
  end,
  url: `/tasks?task=${id}`,
  editable: true,
  taskGid: id,
});
const blocks: Block[] = [
  study("t1", at(9), at(11)),
  study("t2", at(13), at(15)),
  { ...study("g", at(18), at(19)), id: `plan-${TOMORROW}:gym`, source: "plan", kind: "gym", editable: false },
];
const streaming: Bill = {
  id: 1,
  ident: "example-streaming",
  merchantKey: "example-streaming",
  bandPence: null,
  name: "Example Streaming",
  cadence: "monthly",
  anchorOn: "2026-11-10",
  expectedPence: 1_000,
  variable: false,
  category: "subscriptions",
  status: "active",
  addedBy: "engine",
  createdAt: "2026-10-11T05:30:00Z",
  lastPaidOn: "2026-11-10",
  lastPence: 1_000,
  reviewedOn: null,
  verdict: null,
};
const data: BudgetData = {
  balancePence: 250_000,
  allowancePence: 16_000,
  bufferPence: 0,
  bufferFrom: null,
  paydayRule: "last-working-day",
  firstPayday: null,
  categories: [],
  unsortedWeek: 0,
  unsortedLastWeek: 0,
  bills: [streaming],
  planned: [{ id: 7, name: "Example lamp", pence: 6_000, dueOn: "2026-12-05", funding: "safe", weeks: 1 }],
};
export const crossDay = (over: Partial<Snapshot> = {}): Snapshot =>
  snapshot({
    today: CROSS_TODAY,
    study: { blocks, kept: { logs: [], lastDay: "2026-12-06" } },
    money: { data, view: budgetView(data, CROSS_TODAY), forecast: null, alerts: [] },
    lab: [
      { gid: "b1", metric: "Memory bandwidth", gpu: "RX 5700 XT", on: CROSS_TODAY, taskGid: "101", ref: "r-machine" },
    ],
    ...over,
  });
