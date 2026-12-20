// money-look: the first of Money's own prompts (src/lib/money/prompts.ts): payday's
// moves, a bill going out, the balance dipping, a stored alert. Money is read-only to
// Compass, so the card only offers a look; it never moves money or dismisses an alert.

import { addDays } from "../../dates/week.ts";
import { prompts, type Prompt } from "../../money/prompts.ts";
import type { Signal } from "../types.ts";
import { outside } from "../wording.ts";

function headline(p: Prompt): string {
  const kind = p.key.split(":")[0];
  if (kind === "payday") return "It's payday, and your plan has its moves ready. Look them over in Money?";
  if (kind === "bill") return "A bill goes out soon. Have a look in Money?";
  if (kind === "dip") return "Your balance looks low in the days ahead. Have a look at the weeks ahead in Money?";
  if (kind === "behind") return "A goal could use a little more this payday. Have a look in Money?";
  return "Money has a note worth a look. Open Money?";
}

export const moneyLook: Signal = {
  id: "money-look",
  space: "life",
  kind: "review",
  cooldownDays: 1,
  action: "open",
  reads: ["money"],
  propose: ({ today, money }) => {
    if (!money) return null;
    const [p] = prompts(money.data, money.view, money.forecast, money.alerts, today);
    if (!p) return null;
    return {
      text: headline(p),
      // Money's own sentence: its numbers come from Money's code; payee names are shortened.
      why: outside(p.text, 300),
      confidence: p.tone === "warn" ? 0.85 : 0.65,
      evidenceIds: [p.key],
      actionArgs: { href: p.href },
      expiresAt: addDays(today, 1),
      subject: p.key,
    };
  },
};
