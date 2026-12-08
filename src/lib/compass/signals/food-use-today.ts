// food-use-today: cooked leftovers in the fridge whose last safe day is today
// (Leftover.eatBy from src/lib/life/leftovers.ts). Past it, food is never suggested.
// Offers the kitchen, to eat it today or freeze it. The dish is the owner's own cook,
// planned under their food rules already.

import { addDays, shortDate } from "../../dates/week.ts";
import type { Signal } from "../types.ts";
import { outside } from "../wording.ts";

export const foodUseToday: Signal = {
  id: "food-use-today",
  space: "life",
  kind: "notify",
  cooldownDays: 1,
  action: "open",
  propose: ({ today, leftovers }) => {
    const lastDay = (leftovers ?? []).filter((b) => b.where === "fridge" && b.left > 0 && b.eatBy === today);
    const b = lastDay.sort((x, y) => y.left - x.left || x.cookedOn.localeCompare(y.cookedOn))[0];
    if (!b) return null;
    const name = outside(b.name) || "A cooked dish";
    const portions = b.left === 1 ? name : `${b.left} portions of ${name}`;
    return {
      text: `${portions} ${b.left === 1 ? "is" : "are"} best eaten today. Have it for a meal, or freeze it?`,
      why: b.ownCall
        ? "You said it is still fine until today."
        : `Cooked ${shortDate(b.cookedOn)}, it keeps in the fridge until today.`,
      confidence: 0.9,
      evidenceIds: [b.gid],
      actionArgs: { href: "/life/kitchen" },
      expiresAt: addDays(today, 1),
      subject: `${b.gid}:${today}`,
    };
  },
};
