// job-next-step: a job-hunt next step planned for today or before, from Needs
// attention's job actions (src/lib/portal/attention.ts). The earliest comes first.
// Offers the role on the Job hunt page.

import { addDays, shortDate } from "../../dates/week.ts";
import type { Signal } from "../types.ts";
import { outside } from "../wording.ts";

export const jobNextStep: Signal = {
  id: "job-next-step",
  space: "work",
  kind: "notify",
  cooldownDays: 2,
  action: "open",
  // No reads, so its cards are never settled: the roles sit inside attention and are
  // null on their own when the job board can't be read.
  propose: ({ today, attention }) => {
    const due = (attention?.jobs?.actions ?? [])
      .filter((a): a is typeof a & { next_action_on: string } => Boolean(a.next_action_on && a.next_action_on <= today))
      .sort((a, b) => a.next_action_on.localeCompare(b.next_action_on));
    const a = due[0];
    if (!a) return null;
    const step = outside(a.next_action, 80) || "the next step";
    return {
      text: `Next for ${outside(a.company) || "a role"}: ${step}. Make a little time for it today?`,
      why:
        a.next_action_on === today ? "You planned it for today." : `You planned it for ${shortDate(a.next_action_on)}.`,
      confidence: 0.75,
      evidenceIds: [a.gid],
      actionArgs: { href: `/jobs?view=applications&role=${a.gid}` },
      expiresAt: addDays(today, 1),
      subject: `${a.gid}:${a.next_action_on}`,
    };
  },
};
