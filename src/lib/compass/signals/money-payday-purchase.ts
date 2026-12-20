// money-payday-purchase: in the days just after payday, a purchase the owner planned
// that now fits, by Money's own "can I afford it?" check (affordCheck in
// src/lib/money/displaces.ts, the logic behind money_afford). The purchase is checked
// as if it weren't planned yet, so it isn't counted twice. Money is read-only to
// Compass: the card only opens the planned purchases on the Money page.

import { addDays, shortDate } from "../../dates/week.ts";
import { currentPayday } from "../../money/allocate.ts";
import { affordCheck } from "../../money/displaces.ts";
import { pounds } from "../../money/state.ts";
import type { Signal } from "../types.ts";
import { outside } from "../wording.ts";

/** How many days after payday the card may speak, as Money's own payday prompt does. */
export const AFTER_PAYDAY_DAYS = 2;

export const moneyPaydayPurchase: Signal = {
  id: "money-payday-purchase",
  space: "life",
  kind: "review",
  cooldownDays: 3,
  action: "open",
  reads: ["money"],
  propose: ({ today, money }) => {
    if (!money) return null;
    const { data } = money;
    const payday = currentPayday(data, today);
    if (!payday || today > addDays(payday, AFTER_PAYDAY_DAYS)) return null;
    const planned = (data.planned ?? [])
      .filter((p) => p.pence > 0 && p.dueOn >= today)
      .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.pence - b.pence);
    for (const p of planned) {
      const check = affordCheck({ ...data, planned: (data.planned ?? []).filter((x) => x !== p) }, today, p.pence);
      if (check.verdict !== "fits") continue;
      const name = outside(p.name) || "Your planned purchase";
      const way = check.options[0]?.text;
      return {
        text: `Payday's in, and ${name} at ${pounds(p.pence)} fits your plan now. Have a look at it in Money?`,
        why: `You planned it for ${shortDate(p.dueOn)}. ${check.reason}${way ? ` ${way}` : ""}`,
        confidence: 0.6,
        evidenceIds: [`planned:${p.id ?? p.name}`],
        actionArgs: { href: "/life/money#planned-title" },
        expiresAt: addDays(payday, AFTER_PAYDAY_DAYS + 1),
        subject: `${p.id ?? outside(p.name, 40)}:${payday}`,
      };
    }
    return null;
  },
};
