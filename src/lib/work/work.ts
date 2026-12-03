import { addDays, isDay, weekdayIndex } from "../dates/week.ts";

// The work Asana: the owner's own tasks and milestones in their employer's Asana.
// The portal is only another window onto them. Nothing is stored: every read goes
// to Asana (./asana.ts, the one module that talks to it), every change goes back
// there, and only what is assigned to the owner in the one configured workspace is
// ever shown or changed. Pure, so it is tested with node's test runner.

/** The longest name the portal writes. Asana takes more; a task name is a line, not a page. */
export const NAME_MAX = 300;
/** The longest description the portal writes when it adds a task. */
export const NOTES_MAX = 4000;

export type WorkKind = "task" | "milestone";

export type WorkItem = {
  gid: string;
  name: string;
  kind: WorkKind;
  dueOn: string | null;
  completed: boolean;
  /** The projects it is in, by name, for a label. */
  projects: string[];
  /** Where it opens in Asana. */
  url: string | null;
};

export type WorkProject = { gid: string; name: string };

/** A task as Asana sends it, with only the fields the portal asks for. */
export type AsanaWorkTask = {
  gid?: unknown;
  name?: unknown;
  resource_subtype?: unknown;
  due_on?: unknown;
  completed?: unknown;
  permalink_url?: unknown;
  assignee?: { gid?: unknown } | null;
  workspace?: { gid?: unknown } | null;
  memberships?: { project?: { name?: unknown } | null }[] | null;
};

export const isGid = (value: unknown): value is string => typeof value === "string" && /^\d{1,30}$/.test(value);

/**
 * Whether a task is the owner's to see: assigned to them and in the work workspace.
 * Every read and every change checks this, so a mistyped gid or a shared link can
 * never pull in someone else's work.
 */
export function isMine(task: AsanaWorkTask, me: string, workspace: string): boolean {
  return task.assignee?.gid === me && task.workspace?.gid === workspace;
}

/** Asana's task in the portal's shape, or null when it isn't the owner's or is malformed. */
export function fromAsana(task: AsanaWorkTask, me: string, workspace: string): WorkItem | null {
  if (!isMine(task, me, workspace) || !isGid(task.gid) || typeof task.name !== "string") return null;
  const projects = (task.memberships ?? [])
    .map((m) => m?.project?.name)
    .filter((n): n is string => typeof n === "string" && n !== "");
  return {
    gid: task.gid,
    name: task.name,
    kind: task.resource_subtype === "milestone" ? "milestone" : "task",
    dueOn: isDay(task.due_on) ? task.due_on : null,
    completed: task.completed === true,
    projects: [...new Set(projects)],
    url:
      typeof task.permalink_url === "string" && task.permalink_url.startsWith("https://") ? task.permalink_url : null,
  };
}

/** Earliest due first, undated last, then by name. */
export function byDue(a: WorkItem, b: WorkItem): number {
  if (a.dueOn !== b.dueOn) {
    if (a.dueOn === null) return 1;
    if (b.dueOn === null) return -1;
    return a.dueOn < b.dueOn ? -1 : 1;
  }
  return a.name.localeCompare(b.name);
}

export type WorkGroups = {
  milestones: WorkItem[];
  overdue: WorkItem[];
  thisWeek: WorkItem[];
  later: WorkItem[];
  undated: WorkItem[];
};

/** Open items, split the way the page shows them: milestones apart, tasks by when they are due. */
export function groupWork(items: WorkItem[], today: string): WorkGroups {
  const sunday = addDays(today, 6 - weekdayIndex(today));
  const open = items.filter((i) => !i.completed).sort(byDue);
  const tasks = open.filter((i) => i.kind === "task");
  return {
    milestones: open.filter((i) => i.kind === "milestone"),
    overdue: tasks.filter((i) => i.dueOn !== null && i.dueOn < today),
    thisWeek: tasks.filter((i) => i.dueOn !== null && i.dueOn >= today && i.dueOn <= sunday),
    later: tasks.filter((i) => i.dueOn !== null && i.dueOn > sunday),
    undated: tasks.filter((i) => i.dueOn === null),
  };
}

/** A name to write to Asana: trimmed, on one line, and not empty or too long. */
export function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim();
  return name !== "" && [...name].length <= NAME_MAX ? name : null;
}

/** A description: trimmed, null when empty, undefined when too long or not text. */
export function cleanNotes(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const notes = value.trim();
  if (notes === "") return null;
  return [...notes].length <= NOTES_MAX ? notes : undefined;
}
