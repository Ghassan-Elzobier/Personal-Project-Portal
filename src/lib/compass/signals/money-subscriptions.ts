// money-subscriptions: from Money's own history and alerts, a subscription worth a
// second look. First a price rise Money noticed (its price-rise alert), unless Money's
// own first prompt already shows it; else the costliest subscription due Money's
// keep-or-cancel question (reviewDue in src/lib/money/subscriptions.ts: never
// answered, or answered 90 days ago or more). Money is read-only to Compass: the card
// only opens Subscriptions on the Money page; it never cancels or dismisses anything.

import { addDays, shortDate } from "../../dates/week.ts";
import { prompts } from "../../money/prompts.ts";
import { yearlyPence } from "../../money/recurring.ts";
import { pounds } from "../../money/state.ts";
import { REVIEW_DAYS, subscriptions } from "../../money/subscriptions.ts";
import type { Signal } from "../types.ts";
import { outside } from "../wording.ts";

const HREF = "/life/money#subscriptions-title";
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export const moneySubscriptions: Signal = {
  id: "money-subscriptions",
  space: "life",
  kind: "review",
  cooldownDays: 7,
  action: "open",
  reads: ["money"],
  propose: ({ today, money }) => {
    if (!money) return null;
    const { data, view, forecast, alerts } = money;
    const bills = data.bills ?? [];
    // Money-look shows Money's first prompt; this card never repeats it.
    const shown = prompts(data, view, forecast, alerts, today)[0]?.key;

    const rise = alerts.find(
      (a) =>
        a.kind === "price-rise" &&
        `alert:${a.id}` !== shown &&
        Number(a.detail.to_pence) > Number(a.detail.from_pence) &&
        Number(a.detail.from_pence) > 0,
    );
    if (rise) {
      const from = Number(rise.detail.from_pence);
      const to = Number(rise.detail.to_pence);
      const raw = typeof rise.detail.name === "string" ? rise.detail.name : "";
      const name = outside(raw) || "A regular payment";
      const bill = bills.find((b) => b.status === "active" && b.name === raw);
      const yearly = bill ? yearlyPence({ cadence: bill.cadence, expectedPence: to - from }) : null;
      const on = isDay(rise.detail.on) ? ` on ${shortDate(rise.detail.on)}` : "";
      return {
        text: `${name} went up from ${pounds(from)} to ${pounds(to)}. Still worth it to you? Have a look in Money?`,
        why: `Money noticed the new price${on}.${yearly ? ` Over a year that is ${pounds(yearly)} more.` : ""}`,
        confidence: 0.7,
        evidenceIds: [`alert:${rise.id}`],
        actionArgs: { href: HREF },
        expiresAt: addDays(today, 3),
        subject: `alert:${rise.id}`,
      };
    }

    const due = subscriptions(bills, today, null)
      .subscriptions.filter((r) => r.ask && !r.cancelling && r.monthly > 0)
      .sort((a, b) => b.monthly - a.monthly || a.bill.id - b.bill.id)[0];
    if (!due) return null;
    const name = outside(due.bill.name) || "A subscription";
    return {
      text: `${name} costs about ${pounds(due.monthly)} a month. Still using it? Have a look in Money?`,
      why: `Money asks about each subscription every ${REVIEW_DAYS} days, and this one is ready for a look. Letting it go would free about ${pounds(due.weeklySaving)} a week.`,
      confidence: 0.55,
      evidenceIds: [`bill:${due.bill.id}`],
      actionArgs: { href: HREF },
      expiresAt: addDays(today, 3),
      subject: `bill:${due.bill.id}:${due.bill.reviewedOn ?? "never"}`,
    };
  },
};
