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
  /** The day work starts, for the timeline. Asana only keeps one when there is a due day. */
  startOn: string | null;
  dueOn: string | null;
  completed: boolean;
  /** The projects it is in, by name, for a label. */
  projects: string[];
  /** Each project it is in, with its section there. */
  places: WorkPlace[];
  /** Where it opens in Asana. */
  url: string | null;
  /**
   * False for a colleague's milestone in one of the allowed projects: shown on the
   * timeline so the owner can plan around it, never changed.
   */
  mine: boolean;
};

export type WorkPlace = { projectGid: string; project: string; sectionGid: string | null; section: string | null };

export type WorkSection = { gid: string; name: string };
export type WorkProject = { gid: string; name: string; sections: WorkSection[] };

/** A task as Asana sends it, with only the fields the portal asks for. */
export type AsanaWorkTask = {
  gid?: unknown;
  name?: unknown;
  resource_subtype?: unknown;
  start_on?: unknown;
  due_on?: unknown;
  completed?: unknown;
  permalink_url?: unknown;
  assignee?: { gid?: unknown } | null;
  workspace?: { gid?: unknown } | null;
  memberships?:
    { project?: { gid?: unknown; name?: unknown } | null; section?: { gid?: unknown; name?: unknown } | null }[] | null;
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
  if (!isMine(task, me, workspace)) return null;
  return shape(task, true);
}

/**
 * A colleague's milestone, read from one of the allowed projects, or null for
 * anything else: only milestones in the work workspace, and never the owner's own
 * (those come from fromAsana, with their buttons).
 */
export function projectMilestone(task: AsanaWorkTask, me: string, workspace: string): WorkItem | null {
  if (task.workspace?.gid !== workspace || task.resource_subtype !== "milestone" || task.assignee?.gid === me)
    return null;
  return shape(task, false);
}

function shape(task: AsanaWorkTask, mine: boolean): WorkItem | null {
  if (!isGid(task.gid) || typeof task.name !== "string") return null;
  const places: WorkPlace[] = [];
  for (const m of task.memberships ?? []) {
    const p = m?.project;
    if (!p || !isGid(p.gid) || typeof p.name !== "string" || places.some((x) => x.projectGid === p.gid)) continue;
    const s = m.section;
    const named = s && isGid(s.gid) && typeof s.name === "string";
    places.push({
      projectGid: p.gid,
      project: p.name,
      sectionGid: named ? (s.gid as string) : null,
      section: named ? (s.name as string) : null,
    });
  }
  const dueOn = isDay(task.due_on) ? task.due_on : null;
  const startOn = dueOn && isDay(task.start_on) && task.start_on <= dueOn ? task.start_on : null;
  return {
    gid: task.gid,
    name: task.name,
    kind: task.resource_subtype === "milestone" ? "milestone" : "task",
    startOn,
    dueOn,
    completed: task.completed === true,
    projects: [...new Set(places.map((p) => p.project).filter((n) => n !== ""))],
    places,
    url:
      typeof task.permalink_url === "string" && task.permalink_url.startsWith("https://") ? task.permalink_url : null,
    mine,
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
  const open = items.filter((i) => !i.completed && i.mine).sort(byDue);
  const tasks = open.filter((i) => i.kind === "task");
  return {
    milestones: open.filter((i) => i.kind === "milestone"),
    overdue: tasks.filter((i) => i.dueOn !== null && i.dueOn < today),
    thisWeek: tasks.filter((i) => i.dueOn !== null && i.dueOn >= today && i.dueOn <= sunday),
    later: tasks.filter((i) => i.dueOn !== null && i.dueOn > sunday),
    undated: tasks.filter((i) => i.dueOn === null),
  };
}

/**
 * The owner's open work that needs them now: their own tasks and milestones, not
 * done, due on or before tomorrow (late ones included), earliest first. Today
 * shows these in Needs attention.
 */
export function dueWork(items: WorkItem[], today: string): WorkItem[] {
  const tomorrow = addDays(today, 1);
  return items.filter((i) => i.mine && !i.completed && i.dueOn !== null && i.dueOn <= tomorrow).sort(byDue);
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

/**
 * Whether a start and due day can go together: Asana keeps a start day only
 * alongside a due day, on or before it. A message for people, or null when fine.
 */
export function datesProblem(startOn: string | null, dueOn: string | null): string | null {
  if (startOn === null) return null;
  if (dueOn === null) return "A start day needs a due day too.";
  return startOn <= dueOn ? null : "The start day must be on or before the due day.";
}

export type PlaceGroup = { key: string; project: string; section: string | null; items: WorkItem[] };

/**
 * The owner's open work by project, then section, in the order a plan reads: each
 * group's earliest due first, work in no project last. Work in two projects shows
 * under each.
 */
/**
 * The owner's open work by project and section. The private project (`aside`)
 * holds a copy of everything, so work shows there only when it is in no other project.
 */
export function groupByPlace(items: WorkItem[], aside: string | null = null): PlaceGroup[] {
  const groups = new Map<string, PlaceGroup>();
  const put = (key: string, project: string, section: string | null, item: WorkItem) => {
    const g = groups.get(key) ?? { key, project, section, items: [] };
    g.items.push(item);
    groups.set(key, g);
  };
  for (const item of items.filter((i) => !i.completed && i.mine)) {
    if (item.places.length === 0) put("none", "No project", null, item);
    const others = item.places.filter((p) => p.projectGid !== aside);
    for (const p of others.length > 0 ? others : item.places)
      put(`${p.projectGid}:${p.sectionGid ?? ""}`, p.project, p.section, item);
  }
  const first = (g: PlaceGroup) => g.items[0]?.dueOn ?? "9999-12-31";
  return [...groups.values()]
    .map((g) => ({ ...g, items: [...g.items].sort(byDue) }))
    .sort((a, b) => {
      if (a.key === "none" || b.key === "none") return a.key === "none" ? 1 : -1;
      return (
        a.project.localeCompare(b.project) ||
        first(a).localeCompare(first(b)) ||
        (a.section ?? "").localeCompare(b.section ?? "")
      );
    });
}

export type TimelineRow = { item: WorkItem; from: string; to: string };
export type TimelineLane = { key: string; title: string; rows: TimelineRow[] };
export type Timeline = { start: string; end: string; weeks: number; lanes: TimelineLane[]; undated: number };

const DAY_MS = 86_400_000;
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);

/**
 * The timeline: Monday-aligned weeks from two weeks back (or `from`), wide enough
 * for the last due day, 8 to 26 weeks. One lane per project, the owner's work and
 * colleagues' milestones together, each row a bar from start (or due) to due.
 */
export function timeline(items: WorkItem[], today: string, from?: string): Timeline {
  const earliest = from && isDay(from) ? from : addDays(today, -14);
  const start = addDays(earliest, -weekdayIndex(earliest));
  const open = items.filter((i) => !i.completed);
  const dated = open.filter((i) => i.dueOn !== null);
  const lastDue = dated.reduce((max, i) => (i.dueOn! > max ? i.dueOn! : max), today);
  const weeks = Math.min(26, Math.max(8, Math.ceil((dayNumber(lastDue) - dayNumber(start) + 7) / 7)));
  const end = addDays(start, weeks * 7 - 1);
  const lanes = new Map<string, TimelineLane>();
  for (const item of dated) {
    const from = item.startOn ?? item.dueOn!;
    if (item.dueOn! < start || from > end) continue;
    const place = item.places[0];
    const key = place?.projectGid ?? "none";
    const lane = lanes.get(key) ?? { key, title: place?.project ?? "No project", rows: [] };
    if (!lane.rows.some((r) => r.item.gid === item.gid)) lane.rows.push({ item, from, to: item.dueOn! });
    lanes.set(key, lane);
  }
  const sorted = [...lanes.values()]
    .map((l) => ({ ...l, rows: l.rows.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)) }))
    .sort((a, b) => (a.key === "none" ? 1 : b.key === "none" ? -1 : a.title.localeCompare(b.title)));
  return { start, end, weeks, lanes: sorted, undated: open.filter((i) => i.mine && i.dueOn === null).length };
}

/** Where a day falls across the timeline, as a percentage of its width. */
export function position(t: Pick<Timeline, "start" | "weeks">, day: string): number {
  return ((dayNumber(day) - dayNumber(t.start)) / (t.weeks * 7)) * 100;
}

/** The owner's open work that isn't in their private project yet, to add to it. */
export function missingFrom(items: WorkItem[], projectGid: string): WorkItem[] {
  return items.filter((i) => i.mine && !i.completed && !i.places.some((p) => p.projectGid === projectGid));
}

/**
 * Why a project can't be the owner's private one, or null when it can: it must be
 * in the work workspace and private, so gathering never shows anyone else the
 * owner's list.
 */
export function privateProjectProblem(
  project: { workspace?: { gid?: unknown } | null; privacy_setting?: unknown },
  workspace: string,
): string | null {
  if (project.workspace?.gid !== workspace) return "Your private project is not in your work Asana. Check its gid.";
  if (project.privacy_setting !== "private")
    return "Your private project is shared. Make it private to you in Asana, and the portal gathers your work into it.";
  return null;
}

/**
 * The projects the owner has open work in that their portfolio doesn't hold yet,
 * to add to it, leaving out their private project (they keep that one where they
 * put it). In the order the work lists them.
 */
export function projectsMissingFrom(items: WorkItem[], inPortfolio: string[], skip: string | null): string[] {
  const missing: string[] = [];
  for (const item of items) {
    if (!item.mine || item.completed) continue;
    for (const p of item.places)
      if (p.projectGid !== skip && !inPortfolio.includes(p.projectGid) && !missing.includes(p.projectGid))
        missing.push(p.projectGid);
  }
  return missing;
}

/**
 * What to say about allowed projects Asana would not open (moved, deleted or no
 * longer shared with the owner), which a read leaves out rather than stopping at;
 * null when there are none. By gid only: Asana won't say their names.
 */
export function leftOutNote(gids: string[]): string | null {
  if (gids.length === 0) return null;
  const named = gids.map((gid) => `'${gid}'`).join(", ");
  return gids.length === 1
    ? `Asana would not open project ${named}, so it is left out. It may have been moved, deleted or no longer shared with you: take it out of your portfolio or WORK_ASANA_PROJECTS.`
    : `Asana would not open projects ${named}, so they are left out. They may have been moved, deleted or no longer shared with you: take them out of your portfolio or WORK_ASANA_PROJECTS.`;
}

/** Why a portfolio can't be the owner's, or null when it can: in the work workspace, and not public. */
export function portfolioProblem(
  portfolio: { workspace?: { gid?: unknown } | null; public?: unknown },
  workspace: string,
): string | null {
  if (portfolio.workspace?.gid !== workspace) return "Your portfolio is not in your work Asana. Check its gid.";
  if (portfolio.public === true)
    return "Your portfolio is public. Make it private in Asana, and the portal fills it with your projects.";
  return null;
}
