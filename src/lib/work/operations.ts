import "server-only";
import { revalidatePath } from "next/cache";
import { timeZone } from "../config/env";
import { now } from "../dates/clock";
import { dateIn, isDay } from "../dates/week";
import { asanaTracker, workAsanaConfigured, WorkAsanaError, type WorkTracker } from "./asana";
import { cleanName, cleanNotes, isGid, type WorkItem, type WorkProject } from "./work";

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
const NO_KIND = "Say whether it is a task or a milestone.";
const NOTHING = "Say what to change.";
const NOT_FOUND = "That is not one of your tasks in your work Asana.";

const message = (e: unknown, fallback: string) => (e instanceof WorkAsanaError ? e.message : fallback);

export type WorkData = { items: WorkItem[]; projects: WorkProject[]; today: string };

/** The owner's open work and the projects new work may go into, read live; or why not. */
export async function loadWork(): Promise<
  { data: WorkData; configured: true; error?: undefined } | { configured: false; error?: undefined } | { error: string }
> {
  if (!workAsanaConfigured()) return { configured: false };
  try {
    const [items, projects] = await Promise.all([tracker.listMine(), tracker.projects()]);
    return { data: { items, projects, today: dateIn(now(), timeZone()) }, configured: true };
  } catch (e) {
    return { error: message(e, "Your work Asana could not be read. Try again in a minute.") };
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
  dueOn?: unknown;
  notes?: unknown;
  projectGid?: unknown;
};

/** Adds a task or milestone, assigned to the owner. */
export async function addWork(input: AddInput): Promise<Result<WorkItem>> {
  const name = cleanName(input.name);
  if (!name) return { error: NO_NAME };
  const kind = input.kind ?? "task";
  if (kind !== "task" && kind !== "milestone") return { error: NO_KIND };
  const dueOn = input.dueOn === undefined || input.dueOn === null || input.dueOn === "" ? null : input.dueOn;
  if (dueOn !== null && !isDay(dueOn)) return { error: NO_DAY };
  const notes = cleanNotes(input.notes);
  if (notes === undefined) return { error: NO_NOTES };
  const projectGid =
    input.projectGid === undefined || input.projectGid === null || input.projectGid === "" ? null : input.projectGid;
  if (projectGid !== null && !isGid(projectGid)) return { error: NO_PROJECT };
  return change(() => tracker.add({ name, kind, dueOn, notes, projectGid }));
}

export type UpdateInput = { name?: unknown; dueOn?: unknown; completed?: unknown };

/** Renames, re-dates, completes or reopens one of the owner's tasks or milestones. */
export async function updateWork(gid: unknown, input: UpdateInput): Promise<Result<WorkItem>> {
  if (!isGid(gid)) return { error: NOT_FOUND };
  const patch: { name?: string; dueOn?: string | null; completed?: boolean } = {};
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
  if (input.completed !== undefined) {
    if (typeof input.completed !== "boolean") return { error: NOTHING };
    patch.completed = input.completed;
  }
  if (Object.keys(patch).length === 0) return { error: NOTHING };
  return change(() => tracker.update(gid, patch));
}
