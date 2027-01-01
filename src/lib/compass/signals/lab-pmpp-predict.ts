// lab-pmpp-predict: a renderer result the owner recorded in the last few days, on a
// milestone that builds on a PMPP chapter (the unit's `needs` in
// src/lib/study/rendering.ts). Before the owner reads the number, the card asks what
// they expect the change did, and offers the chapter as a hint, never the answer: it
// names the result, never its value, and holds no book text (.claude/rules/study.md).
// Opens the milestone's task, where the result and the chapter's link sit.

import { addDays } from "../../dates/week.ts";
import { findUnit } from "../../study/plans.ts";
import type { Signal } from "../types.ts";
import { outside } from "../wording.ts";

/** A result recorded this many days ago or fewer still counts as new. */
export const RECENT_DAYS = 2;

/** What the prediction asks about, by the metric recorded. */
function focus(metric: string): string {
  if (metric === "Memory bandwidth" || metric === "Compute throughput") return "memory traffic";
  if (metric === "SIMD efficiency") return "how many lanes stay busy";
  if (metric === "Frame time" || metric === "Million rays per second") return "frame time";
  if (metric === "Sort time") return "the sort's time";
  return "this result";
}

export const labPmppPredict: Signal = {
  id: "lab-pmpp-predict",
  space: "work",
  kind: "question",
  cooldownDays: 3,
  action: "open",
  reads: ["lab"],
  propose: ({ today, lab }) => {
    const since = addDays(today, -RECENT_DAYS);
    const recent = (lab ?? [])
      .filter((r) => r.on >= since && r.on <= today && r.ref && r.taskGid)
      .sort((a, b) => b.on.localeCompare(a.on) || a.gid.localeCompare(b.gid));
    for (const r of recent) {
      const found = findUnit(r.ref);
      if (!found || found.plan.mode !== "lab") continue;
      const chapter = (found.unit.needs ?? []).map((ref) => findUnit(ref)).find((u) => u?.plan.project === "pmpp");
      if (!chapter) continue;
      const metric = outside(r.metric, 40) || "a result";
      const gpu = outside(r.gpu, 30);
      return {
        text: `You recorded ${metric} for ${outside(found.unit.short, 60)}. Before you look at the number: what do you expect this change does to ${focus(r.metric)}?`,
        why: `A hint, not the answer: it builds on ${chapter.unit.short}. Jot your guess down, then compare it with the result${gpu ? ` on the ${gpu}` : ""}.`,
        confidence: 0.55,
        evidenceIds: [r.gid],
        actionArgs: { href: `/tasks?project=${found.plan.project}&task=${encodeURIComponent(r.taskGid!)}` },
        expiresAt: addDays(r.on, RECENT_DAYS + 1),
        subject: `${r.ref}:${r.on}`,
      };
    }
    return null;
  },
};
