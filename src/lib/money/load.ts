import "server-only";
import { timeZone } from "../config/env";
import { now } from "../dates/clock";
import { reportCaught } from "../errors/report-caught";
import { addDays, dateIn } from "../dates/week";
import { mondayOf, monthStart, parseBudget, type BudgetData, type BudgetView } from "./budget";
import { checkIn, type CheckIn } from "./checkin";
import type { Forecast } from "./forecast";
import { ongoingPlans, withOngoing, type OngoingPlan } from "./ongoing";
import { planNumbers } from "./plan";
import { prompts, type Prompt } from "./prompts";
import { parseMoney, parseTransactions, type MoneyState, type Txn } from "./state";
import { MoneyStoreError, readBudget, readMoney, readTransactions } from "./store";

/** How far back the Money page lists transactions. */
const LIST_DAYS = 60;

export type MoneyPage = {
  state: MoneyState;
  txns: Txn[];
  budget: BudgetData;
  view: BudgetView;
  forecast: Forecast | null;
  /** Each regular cost's card: when it fits, at the plan and at the recent pace. */
  ongoing: OngoingPlan[];
  /** The goals the owner left out: `budget` and everything worked out from it leave them out. */
  without: number[];
  today: string;
};

/**
 * The budget for `today`, read once: `read` as the database sends it, parsed, which the
 * regular costs' cards need (ongoingPlans), and `data` with every regular cost counted and
 * every goal the owner unticked left out (budgetData). Read every budget through this; the
 * week's view and the forecast come from planNumbers (plan.ts).
 */
export async function readPlan(today: string): Promise<{ read: BudgetData; data: BudgetData }> {
  const read = parseBudget(await readBudget(monthStart(today), mondayOf(today)));
  return { read, data: withOngoing(read, today) };
}

/** The Money state with recent transactions and the budget, or a message saying why it could not be read. */
export async function loadMoney(): Promise<(MoneyPage & { error?: undefined }) | { error: string }> {
  try {
    const today = dateIn(now(), timeZone());
    const [money, txns, { read, data }] = await Promise.all([
      readMoney(monthStart(today)),
      readTransactions(addDays(today, -LIST_DAYS)),
      readPlan(today),
    ]);
    const { view, forecast } = planNumbers(data, today);
    return {
      state: parseMoney(money),
      txns: parseTransactions(txns),
      budget: data,
      view,
      forecast,
      ongoing: ongoingPlans(read, today),
      without: (data.leftOut ?? []).map((g) => g.id),
      today,
    };
  } catch (e) {
    await reportCaught(e, { route: "/life/money", context: "money read" }, [MoneyStoreError]);
    return { error: e instanceof MoneyStoreError ? e.message : "Money could not be read. Try again in a minute." };
  }
}

/**
 * What Today shows of Money: the week's numbers, the Monday check-in, and up to two
 * prompts, only for what needs the owner (prompts.ts). Null when Money isn't set up or can't be read.
 */
export async function loadToday(): Promise<{
  data: BudgetData;
  view: BudgetView;
  prompts: Prompt[];
  /** The Monday check-in on last week, Monday to Wednesday until the owner taps it. */
  checkIn: CheckIn | null;
  today: string;
} | null> {
  try {
    const today = dateIn(now(), timeZone());
    const [{ data }, money] = await Promise.all([readPlan(today), readMoney(monthStart(today))]);
    const { view, forecast } = planNumbers(data, today);
    return {
      data,
      view,
      prompts: prompts(data, view, forecast, parseMoney(money).alerts, today),
      checkIn: checkIn(data, view, today),
      today,
    };
  } catch {
    return null;
  }
}
