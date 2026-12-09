import "server-only";
import { revalidatePath } from "next/cache";
import { timeZone, workAsanaMyProjectGid } from "../config/env";
import { now } from "../dates/clock";
import { dateIn, isDay } from "../dates/week";
import { asanaTracker, workAsanaConfigured, WorkAsanaError, type Gathered, type WorkTracker } from "./asana";
import { cleanName, cleanNotes, datesProblem, dueWork, isGid, type WorkItem, type WorkProject } from "./work";

// Every read and change of the work Asana, shared by the Work Asana page's actions
// and Claude's tools (./connector.ts), so a button and a tool can never allow
// different things. Each answers { error } with a message for people rather than
// throwing, and no message repeats a name: errors can end up in public bug reports.
// Callers check for the owner first (the page's actions with requireOwner; the
// connector's route only serves the owner's token).

export type Result<T> = { value: T; error?: undefined } | { error: string };

export const PAGE = "/work-asana";

/** The tracker in use. Swapping Asana for another service changes only this line and ./asana.ts. */
const tracker: WorkTracker = asanaTracker;

const NOT_SET_UP = "The work Asana is not set up yet. Add its token and workspace in the portal's settings.";
const NO_NAME = "Write what it is, in up to 300 characters.";
const NO_DAY = "Pick a real day, or none.";
const NO_NOTES = "The description fits in 4,000 characters.";
const NO_PROJECT = "Pick one of the projects set up for the portal, or none.";
const NO_SECTION = "Pick a section of one of the projects set up for the portal.";
const NO_KIND = "Say whether it is a task or a milestone.";
const NOTHING = "Say what to change.";
const NOT_FOUND = "That is not one of your tasks in your work Asana.";

const message = (e: unknown, fallback: string) => (e instanceof WorkAsanaError ? e.message : fallback);

export type WorkData = {
  items: WorkItem[];
  /** Colleagues' milestones in the allowed projects, read only, for the timeline; empty when not asked for. */
  milestones: WorkItem[];
  projects: WorkProject[];
  /** Allowed projects Asana would not open, by gid: left out of the read, and named. */
  leftOut: string[];
  today: string;
  /** The owner's private project, which mirrors their work: views leave it out where the work has another place. */
  privateProject: string | null;
  /** What gathering into the owner's private project did on this read: null when none is set. */
  gathered: Gathered | { error: string } | null;
};

/** Adds the owner's open work to their private project; a failure is kept, never thrown, so the read still shows. */
async function gatherInto(items: WorkItem[]): Promise<{ items: WorkItem[]; gathered: WorkData["gathered"] }> {
  try {
    const gathered = await tracker.gather(items);
    // Re-read only when something moved, so the lists show the private project too.
    return { items: gathered && gathered.added > 0 ? await tracker.listMine() : items, gathered };
  } catch (e) {
    return { items, gathered: { error: message(e, "Your work could not be gathered into your private project.") } };
  }
}

/**
 * The owner's open work and the projects new work may go into, read live; or why not.
 * Colleagues' milestones are read only when asked for (the timeline, Claude's list):
 * they take a read of every allowed project's tasks.
 */
export async function loadWork({ milestones: withMilestones = true }: { milestones?: boolean } = {}): Promise<
  { data: WorkData; configured: true; error?: undefined } | { configured: false; error?: undefined } | { error: string }
> {
  if (!workAsanaConfigured()) return { configured: false };
  try {
    const [listed, milestones, { projects, leftOut }] = await Promise.all([
      tracker.listMine(),
      withMilestones ? tracker.projectMilestones() : Promise.resolve([]),
      tracker.projects(),
    ]);
    const { items, gathered } = await gatherInto(listed);
    return {
      data: {
        items,
        milestones,
        projects,
        leftOut,
        gathered,
        privateProject: workAsanaMyProjectGid(),
        today: dateIn(now(), timeZone()),
      },
      configured: true,
    };
  } catch (e) {
    return { error: message(e, "Your work Asana could not be read. Try again in a minute.") };
  }
}

/** How long Today waits for the work Asana before leaving its lines out. */
const DUE_WAIT_MS = 3000;

/**
 * The owner's open work that is late or due by tomorrow, for Today: one light read
 * (who am I, then my open tasks), never a gather, so Today never writes to Asana.
 * Null when the work Asana is not set up, fails or takes over 3 s; never throws, so
 * Today leaves the lines out and /work-asana says why.
 */
export async function loadWorkDue(): Promise<WorkItem[] | null> {
  if (!workAsanaConfigured()) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), DUE_WAIT_MS);
  });
  const read = tracker.listMine().then(
    (items) => dueWork(items, dateIn(now(), timeZone())),
    () => null,
  );
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function change<T>(run: () => Promise<T>): Promise<Result<T>> {
  if (!workAsanaConfigured()) return { error: NOT_SET_UP };
  try {
    const value = await run();
    revalidatePath(PAGE);
    return { value };
  } catch (e) {
    return { error: message(e, "That didn't reach Asana. Try again.") };
  }
}

export type AddInput = {
  name: unknown;
  kind?: unknown;
  startOn?: unknown;
  dueOn?: unknown;
  notes?: unknown;
  projectGid?: unknown;
  sectionGid?: unknown;
};

const blank = (v: unknown) => v === undefined || v === null || v === "";

/** Adds a task or milestone, assigned to the owner. */
export async function addWork(input: AddInput): Promise<Result<WorkItem>> {
  const name = cleanName(input.name);
  if (!name) return { error: NO_NAME };
  const kind = input.kind ?? "task";
  if (kind !== "task" && kind !== "milestone") return { error: NO_KIND };
  const dueOn = blank(input.dueOn) ? null : input.dueOn;
  if (dueOn !== null && !isDay(dueOn)) return { error: NO_DAY };
  const startOn = blank(input.startOn) ? null : input.startOn;
  if (startOn !== null && !isDay(startOn)) return { error: NO_DAY };
  const problem = datesProblem(startOn, dueOn);
  if (problem) return { error: problem };
  const notes = cleanNotes(input.notes);
  if (notes === undefined) return { error: NO_NOTES };
  const projectGid = blank(input.projectGid) ? null : input.projectGid;
  if (projectGid !== null && !isGid(projectGid)) return { error: NO_PROJECT };
  const sectionGid = blank(input.sectionGid) ? null : input.sectionGid;
  if (sectionGid !== null && (!isGid(sectionGid) || projectGid === null)) return { error: NO_SECTION };
  return change(() => tracker.add({ name, kind, startOn, dueOn, notes, projectGid, sectionGid }));
}

export type UpdateInput = {
  name?: unknown;
  startOn?: unknown;
  dueOn?: unknown;
  completed?: unknown;
  sectionGid?: unknown;
};

/** Renames, re-dates, completes or reopens one of the owner's tasks or milestones. */
export async function updateWork(gid: unknown, input: UpdateInput): Promise<Result<WorkItem>> {
  if (!isGid(gid)) return { error: NOT_FOUND };
  const patch: {
    name?: string;
    startOn?: string | null;
    dueOn?: string | null;
    completed?: boolean;
    sectionGid?: string;
  } = {};
  if (input.name !== undefined) {
    const name = cleanName(input.name);
    if (!name) return { error: NO_NAME };
    patch.name = name;
  }
  if (input.dueOn !== undefined) {
    const dueOn = input.dueOn === null || input.dueOn === "" ? null : input.dueOn;
    if (dueOn !== null && !isDay(dueOn)) return { error: NO_DAY };
    patch.dueOn = dueOn;
  }
  if (input.startOn !== undefined) {
    const startOn = input.startOn === null || input.startOn === "" ? null : input.startOn;
    if (startOn !== null && !isDay(startOn)) return { error: NO_DAY };
    patch.startOn = startOn;
  }
  if (input.sectionGid !== undefined) {
    if (!isGid(input.sectionGid)) return { error: NO_SECTION };
    patch.sectionGid = input.sectionGid;
  }
  if (input.completed !== undefined) {
    if (typeof input.completed !== "boolean") return { error: NOTHING };
    patch.completed = input.completed;
  }
  if (Object.keys(patch).length === 0) return { error: NOTHING };
  return change(() => tracker.update(gid, patch));
}

/**
 * Gathers the owner's open work into their private project now: the page's Sync
 * button and the scheduled run (/api/work-asana/gather). Null when none is set.
 */
export async function gatherNow(): Promise<Result<Gathered | null>> {
  return change(async () => tracker.gather(await tracker.listMine()));
}

/** One of the owner's own tasks or milestones, read live: for blocking time on it in the calendar. */
export async function ownWork(gid: unknown): Promise<Result<WorkItem>> {
  if (!workAsanaConfigured()) return { error: NOT_SET_UP };
  if (!isGid(gid)) return { error: NOT_FOUND };
  try {
    return { value: await tracker.get(gid) };
  } catch (e) {
    return { error: message(e, "Your work Asana could not be read. Try again in a minute.") };
  }
}
