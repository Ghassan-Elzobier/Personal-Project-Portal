import { projectDef } from "../config/projects.ts";
import { dateIn } from "../dates/week.ts";
import type { TaskView } from "./data.ts";
import type { Unscheduled } from "./schedule.ts";

// The Schedule's To plan list. Pure. An open task needs a time when it has none,
// or when its only slot ended before the viewed week and has passed: last week's
// missed block would otherwise drop off the plan without a word when the week turns.

export function toPlan(
  tasks: TaskView[],
  { weekStartsAt, now, timeZone }: { weekStartsAt: Date; now: Date; timeZone: string },
): Unscheduled[] {
  // A slot this week or later stays on the grid; a viewed future week never calls a live slot missed.
  const cutoff = Math.min(weekStartsAt.getTime(), now.getTime());
  const stale = (t: TaskView) => t.dueAt !== null && new Date(t.dueAt).getTime() <= cutoff;
  return tasks
    .filter((t) => !t.completed && !t.milestone && (!t.dueAt || stale(t)))
    .sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999"))
    .map((t) => ({
      gid: t.gid,
      title: t.name,
      project: projectDef(t.project).title,
      dueOn: t.dueOn,
      stage: t.stage,
      ...(t.dueAt ? { missedOn: dateIn(new Date(t.dueAt), timeZone) } : {}),
    }));
}
