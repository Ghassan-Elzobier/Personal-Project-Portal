// gym-lighter-week: the gym's own deload check (lighterWeekDue in
// src/lib/life/gym/deload.ts) says a lighter week is due. Offers to take it this week,
// which the owner's tap saves through setLighterWeek.

import { addDays, weekdayIndex } from "../../dates/week.ts";
import { LIGHTER_AFTER_DAYS, lighterWeekDue } from "../../life/gym/deload.ts";
import type { Signal } from "../types.ts";

export const gymLighterWeek: Signal = {
  id: "gym-lighter-week",
  space: "life",
  kind: "question",
  cooldownDays: 14,
  action: "gym.lighter-week",
  reads: ["gym"],
  propose: ({ today, gym }) => {
    if (!gym) return null;
    const reason = lighterWeekDue(gym.sessions, gym.sets, today, gym.lighterWeek, gym.missing);
    if (!reason) return null;
    const monday = addDays(today, -weekdayIndex(today));
    return {
      text: "A lighter week could do you good: half the sets, the same weight. Take it this week?",
      why: `${reason} After ${LIGHTER_AFTER_DAYS / 7} weeks or more of training, a lighter week helps you recover.`,
      confidence: 0.6,
      evidenceIds: [],
      actionArgs: { day: today },
      // It stands for this week only: from next Monday it no longer shows.
      expiresAt: addDays(monday, 7),
      subject: monday,
    };
  },
};
