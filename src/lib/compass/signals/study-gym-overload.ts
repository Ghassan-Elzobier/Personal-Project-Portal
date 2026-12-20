// study-gym-overload: a day this week with a lot of study planned and a gym session
// from the Life plan beside it. Offers to move one of that day's study blocks to the
// first free time on a lighter day with no gym, found the way the Schedule finds a
// gap (placeShort in src/lib/calendar/free-slot.ts), over everything already on the
// week, Google's sessions and events included. The owner's tap makes the move
// through the Schedule's own moveBlock action; the gym session never moves.

import { placeShort, type Taken } from "../../calendar/free-slot.ts";
import { addDays, clock, shortDate } from "../../dates/week.ts";
import type { Block } from "../../portal/schedule.ts";
import type { Signal } from "../types.ts";
import { outside } from "../wording.ts";

/** A day with at least this many minutes of study still ahead counts as heavy. */
export const HEAVY_MINUTES = 4 * 60;

const isStudy = (b: Block) => (b.source === "asana" || b.source === "session") && !b.completed;
const isGym = (b: Block) => b.source === "plan" && b.kind === "gym";
const hours = (minutes: number) => `${Math.round((minutes / 60) * 10) / 10} h`;

export const studyGymOverload: Signal = {
  id: "study-gym-overload",
  space: "work",
  kind: "question",
  cooldownDays: 2,
  action: "schedule.move-block",
  reads: ["study"],
  propose: ({ today, now, study }) => {
    if (!study) return null;
    const { blocks } = study;
    const lastDay = study.kept.lastDay;
    // Only what is still ahead: today from now on, and the days after it whose blocks are known.
    const ahead = (b: Block) => b.date > today || (b.date === today && b.start >= now);
    const days: string[] = [];
    for (let d = today; d <= lastDay; d = addDays(d, 1)) days.push(d);
    const studyOn = (d: string) =>
      blocks.filter((b) => b.date === d && isStudy(b) && ahead(b)).reduce((t, b) => t + (b.end - b.start), 0);
    const gymOn = (d: string) => blocks.find((b) => b.date === d && isGym(b) && ahead(b));
    const taken: Taken[] = blocks.map((b) => ({ date: b.date, start: b.start, end: b.end }));

    for (const day of days) {
      const gym = gymOn(day);
      const minutes = studyOn(day);
      if (!gym || minutes < HEAVY_MINUTES) continue;
      // The day's last movable study block is the one most likely to sit after the gym.
      const movable = blocks
        .filter((b) => b.date === day && isStudy(b) && ahead(b) && b.editable)
        .sort((a, b) => b.start - a.start);
      for (const block of movable) {
        const duration = block.end - block.start;
        const lighter = days.filter((d) => d !== day && !gymOn(d) && studyOn(d) + duration < HEAVY_MINUTES);
        const [to] = placeShort({ taken, days: lighter, today, now, short: duration, block: duration, limit: 1 });
        if (!to || to.duration !== duration) continue;
        const on = (d: string) => (d === today ? "today" : d === addDays(today, 1) ? "tomorrow" : shortDate(d));
        const named = on(day);
        const title = outside(block.title) || "a study block";
        return {
          text: `${named[0].toUpperCase()}${named.slice(1)} has ${hours(minutes)} of study and a gym session. Move ${title} to ${on(to.date)} at ${clock(to.start)} to lighten it?`,
          why: `${hours(minutes)} of study is planned on ${shortDate(day)}, beside the gym at ${clock(gym.start)}. ${shortDate(to.date)} has room and no gym.`,
          confidence: 0.6,
          evidenceIds: [block.id, gym.id],
          actionArgs: {
            source: block.source,
            id: block.id.split(":")[0],
            date: to.date,
            start: to.start,
            duration,
          },
          expiresAt: addDays(day, 1),
          subject: `${day}:${block.id}`,
        };
      }
    }
    return null;
  },
};
