// Every Compass signal, in priority order: when two cards are equally sure, the
// earlier signal's goes first. Add a new one with /compass-signal; collectCards
// (../collect.ts) runs them all under the same budget, quiet hours, cooldowns and
// de-duplication. Ids never change once shipped.

import type { Signal } from "../types.ts";
import { blockedTask } from "./blocked-task.ts";
import { foodUseToday } from "./food-use-today.ts";
import { gymLighterWeek } from "./gym-lighter-week.ts";
import { jobNextStep } from "./job-next-step.ts";
import { labPmppPredict } from "./lab-pmpp-predict.ts";
import { moneyLook } from "./money-look.ts";
import { moneyPaydayPurchase } from "./money-payday-purchase.ts";
import { moneySubscriptions } from "./money-subscriptions.ts";
import { recallDue } from "./recall-due.ts";
import { studyGymOverload } from "./study-gym-overload.ts";
import { studyMissed } from "./study-missed.ts";

export const SIGNALS: readonly Signal[] = [
  foodUseToday,
  moneyLook,
  studyMissed,
  blockedTask,
  jobNextStep,
  recallDue,
  gymLighterWeek,
  studyGymOverload,
  moneyPaydayPurchase,
  moneySubscriptions,
  labPmppPredict,
];
