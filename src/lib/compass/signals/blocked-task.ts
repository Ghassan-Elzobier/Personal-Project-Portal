// blocked-task: a task marked blocked, from Needs attention's list (src/lib/portal/attention.ts).
// Offers the task, to ask for help or split it.

import { addDays } from "../../dates/week.ts";
import type { Signal } from "../types.ts";
import { outside } from "../wording.ts";

export const blockedTask: Signal = {
  id: "blocked-task",
  space: "work",
  kind: "question",
  cooldownDays: 3,
  action: "open",
  reads: ["attention"],
  propose: ({ today, attention }) => {
    const blocked = attention?.blocked ?? [];
    const first = blocked[0];
    if (!first) return null;
    const more = blocked.length - 1;
    return {
      text: `${outside(first.name) || "A task"} is blocked. Ask someone for help, or split off a smaller first step?`,
      why:
        more > 0
          ? `It is marked blocked in your tasks, with ${more} more ${more === 1 ? "task" : "tasks"} like it.`
          : "It is marked blocked in your tasks.",
      confidence: 0.7,
      evidenceIds: [first.url],
      actionArgs: { href: first.url },
      expiresAt: addDays(today, 1),
      subject: first.url,
    };
  },
};
