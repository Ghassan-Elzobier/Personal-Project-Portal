// study-missed: a study block that passed with no session logged, today's or one still
// owed from earlier this week, with the next free time Today offers it (yourDay in
// src/lib/portal/day.ts). Offers that move, which the owner's tap makes through the
// Schedule's own moveBlock action.

import { addDays, clock, shortDate } from "../../dates/week.ts";
import { yourDay } from "../../portal/day.ts";
import type { Signal } from "../types.ts";
import { outside } from "../wording.ts";

export const studyMissed: Signal = {
  id: "study-missed",
  space: "work",
  kind: "question",
  cooldownDays: 1,
  action: "schedule.move-block",
  reads: ["study"],
  propose: ({ today, now, study }) => {
    if (!study) return null;
    const day = yourDay(today, study.blocks, null, now, study.kept);
    const owed = [
      ...day.items.filter((i) => i.kind === "study" && i.missed && !i.done),
      ...day.carried.filter((i) => i.kind === "study"),
    ].filter((i) => i.move);
    const item = owed[0];
    const move = item?.move;
    if (!item || !move) return null;
    const on = item.date ?? today;
    const when = move.date === today ? `at ${clock(move.start)}` : `tomorrow at ${clock(move.start)}`;
    return {
      text: `${outside(item.title) || "Your study block"} could still have its time. There's room ${when}. Move it there?`,
      why: `Its block ${on === today ? "today" : `on ${shortDate(on)}`} at ${clock(item.start)} has passed with no session logged.`,
      confidence: 0.7,
      evidenceIds: [item.key],
      actionArgs: {
        source: move.source,
        id: move.id,
        date: move.date,
        start: move.start,
        duration: move.duration,
      },
      expiresAt: addDays(today, 1),
      subject: `${item.key}:${today}`,
    };
  },
};
