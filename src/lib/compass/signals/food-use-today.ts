// food-use-today: cooked leftovers in the fridge whose last safe day is today
// (Leftover.eatBy from src/lib/life/leftovers.ts). Past it, food is never suggested.
// Offers the kitchen, to eat it today or freeze it. Before it is suggested, the dish's
// recipe is checked against the owner's current food rules with `verdict` from
// src/lib/life/nutrition.ts, the check the meal suggestions use: a dish cooked before
// a rule changed is never offered. When the rules or the recipe can't be read, it
// stays quiet.

import { addDays, shortDate } from "../../dates/week.ts";
import { verdict } from "../../life/nutrition.ts";
import type { Signal } from "../types.ts";
import { outside } from "../wording.ts";

export const foodUseToday: Signal = {
  id: "food-use-today",
  space: "life",
  kind: "notify",
  cooldownDays: 1,
  action: "open",
  reads: ["leftovers", "food"],
  propose: ({ today, leftovers, food }) => {
    if (!food) return null;
    const recipes = new Map(food.recipes.map((r) => [r.key, r]));
    const allowed = (key: string) => {
      const r = recipes.get(key);
      return r !== undefined && verdict(r, food.rules).ok;
    };
    const lastDay = (leftovers ?? []).filter(
      (b) => b.where === "fridge" && b.left > 0 && b.eatBy === today && allowed(b.recipe),
    );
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
