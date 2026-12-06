// Today's Needs attention list, built in one place so the Today page and Claude's
// get_today say the same things in the same order. Pure: the callers load the
// pieces (each read may have failed) and pass them in.

import { shortDate, weekdayIndex } from "../dates/week.ts";

export type Attention = { text: string; href?: string; tone: "coral" | "sand" | "aqua" };

/** A read that may have failed, as `attempt` in data.ts returns it. */
type Read<T> = { ok: true; value: T } | { ok: false; error: string };

export type AttentionInput = {
  date: string;
  /** Settings the deployment is missing. */
  problems: string[];
  /** Each configured project: its title, whether its open tasks could be read, its Sunday update and what was finished this week. */
  projects: {
    title: string;
    open: Read<unknown>;
    posted: Read<boolean>;
    finished: Read<{ gid: string; custom_fields: { name: string; text_value?: string | null }[] }[]>;
  }[];
  /** The line for a lapsed Google connection, or null. */
  calendar: Attention | null;
  blocked: { name: string; url: string }[];
  /** Recall cards due by today. */
  reviewsDue: number;
  /** The job hunt, when it could be read. */
  jobs: {
    actions: { gid: string; company: string; next_action: string | null; next_action_on: string | null }[];
    unplanned: number;
  } | null;
  /** Client milestones late, due today or tomorrow, soonest first. */
  milestones: { project: string; milestone: { title: string; dueOn: string | null } }[];
  /** The owner's work Asana tasks late, due today or tomorrow. */
  work: { name: string; dueOn: string | null }[];
};

/** At most this many work Asana lines; the rest are counted in one more. */
export const WORK_LINES = 3;

/** Recall cards due by this day. */
export function reviewsDueBy(reviews: { due_on: string | null }[], date: string): number {
  return reviews.filter((r) => r.due_on && r.due_on <= date).length;
}

function when(due: string, date: string): string {
  return due < date ? `overdue since ${shortDate(due)}` : due === date ? "due today" : "due tomorrow";
}

export function needsAttention(input: AttentionInput): Attention[] {
  const { date, projects } = input;
  const attention: Attention[] = [];
  for (const problem of input.problems) attention.push({ text: problem, tone: "sand" });
  for (const p of projects) {
    if (!p.open.ok) attention.push({ text: `${p.title}: ${p.open.error}`, tone: "coral" });
  }
  // A lapsed Google connection leaves the day and the Life plan short of real events.
  if (input.calendar) attention.push(input.calendar);
  for (const t of input.blocked) {
    attention.push({ text: `Blocked: ${t.name}. Ask for help or split it.`, href: t.url, tone: "coral" });
  }
  // From Saturday, nudge about the Sunday update for each project not yet posted.
  if (weekdayIndex(date) >= 5) {
    const missing = projects.filter((p) => p.posted.ok && !p.posted.value).map((p) => p.title);
    if (missing.length) {
      attention.push({ text: `Sunday update not posted yet for ${missing.join(", ")}.`, href: "/week", tone: "sand" });
    }
  }
  const reviews = input.reviewsDue;
  if (reviews > 0) {
    attention.push({
      text: `${reviews} ${reviews === 1 ? "thing" : "things"} to recall today. Short and worth doing first.`,
      href: "/study",
      tone: "aqua",
    });
  }
  for (const a of input.jobs?.actions ?? []) {
    if (a.next_action_on && a.next_action_on <= date) {
      attention.push({
        text: `Job hunt: ${a.next_action}, ${a.company}.`,
        href: `/jobs?view=applications&role=${a.gid}`,
        tone: a.next_action_on < date ? "coral" : "sand",
      });
    }
  }
  // A client milestone not yet accepted that is late, or due today or tomorrow.
  for (const d of input.milestones) {
    const due = d.milestone.dueOn!;
    attention.push({
      text: `Client: ${d.milestone.title}, ${d.project}, ${when(due, date)}.`,
      href: "/clients",
      tone: due < date ? "coral" : "sand",
    });
  }
  // The owner's own work in their job's Asana: three lines, then a count.
  const work = input.work;
  for (const w of work.slice(0, WORK_LINES)) {
    const due = w.dueOn!;
    attention.push({
      text: `Work: ${w.name}, ${when(due, date)}.`,
      href: "/work-asana",
      tone: due < date ? "coral" : "sand",
    });
  }
  if (work.length > WORK_LINES) {
    const more = work.length - WORK_LINES;
    attention.push({
      text: `And ${more} more work ${more === 1 ? "task" : "tasks"} due.`,
      href: "/work-asana",
      tone: work.slice(WORK_LINES).some((w) => w.dueOn! < date) ? "coral" : "sand",
    });
  }
  // One quiet line for all of them: a role in progress with no dated next step never shows above.
  const unplanned = input.jobs?.unplanned ?? 0;
  if (unplanned > 0) {
    attention.push({
      text: `Job hunt: ${unplanned} ${unplanned === 1 ? "role has" : "roles have"} no next step.`,
      href: "/jobs?view=applications",
      tone: "aqua",
    });
  }
  const noEvidence = projects.flatMap((p) =>
    p.finished.ok
      ? p.finished.value
          .filter((t) => !t.custom_fields.find((f) => f.name === "Evidence")?.text_value)
          .map((t) => t.gid)
      : [],
  );
  if (noEvidence.length === 1) {
    attention.push({
      text: "A task you finished this week has no evidence link. Mentors click Evidence to check the work.",
      href: `/log?task=${noEvidence[0]}`,
      tone: "aqua",
    });
  } else if (noEvidence.length > 1) {
    attention.push({
      text: `${noEvidence.length} tasks you finished this week have no evidence link. Mentors click Evidence to check the work.`,
      href: `/log?task=${noEvidence[0]}`,
      tone: "aqua",
    });
  }
  return attention;
}
