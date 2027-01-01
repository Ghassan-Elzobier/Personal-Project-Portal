// recall-due: recall cards due by today, from Needs attention's count (reviewsDueBy in
// src/lib/portal/attention.ts). Offers a short session on Study.

import { addDays } from "../../dates/week.ts";
import type { Signal } from "../types.ts";

export const recallDue: Signal = {
  id: "recall-due",
  space: "work",
  kind: "notify",
  cooldownDays: 1,
  action: "open",
  // The due count is 0 when the study snapshot failed to read, and lab is null then too.
  reads: ["attention", "lab"],
  propose: ({ today, attention }) => {
    const n = attention?.reviewsDue ?? 0;
    if (n <= 0) return null;
    return {
      text: `${n} ${n === 1 ? "thing is" : "things are"} ready to recall. A few minutes on them now?`,
      why: "Recall works best a little and often, and these came due by today.",
      confidence: 0.6,
      evidenceIds: [],
      actionArgs: { href: "/study" },
      expiresAt: addDays(today, 1),
      subject: today,
    };
  },
};
