import "server-only";
import { AsanaError, field, listTasks, type AsanaTask } from "./tracker";
import { projectGid, timeZone } from "../config/env";
import { type ProjectKey } from "../config/projects";
import { dateIn } from "../dates/week";

// A task as the pages and the study plans see it, whichever backend holds it. Every
// loader returns a result rather than throwing, so one broken project never blanks
// the whole page.

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export async function attempt<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (err) {
    const message =
      err instanceof AsanaError ? err.message : "Something went wrong reading your tasks. Try again in a minute.";
    if (!(err instanceof AsanaError)) console.error(err);
    return { ok: false, error: message };
  }
}

export type TaskView = {
  gid: string;
  name: string;
  project: ProjectKey;
  section: string | null;
  sectionGid: string | null;
  notes: string;
  ref: string | null;
  exerciseCount: number | null;
  completed: boolean;
  completedAt: string | null;
  dueOn: string | null;
  dueAt: string | null;
  startOn: string | null;
  startAt: string | null;
  milestone: boolean;
  url: string;
  stage: string | null;
  phase: string | null;
  type: string | null;
  hours: number;
  evidence: string | null;
  stageOptions: string[];
};

export function toView(task: AsanaTask, project: ProjectKey): TaskView {
  const gid = projectGid(project);
  const membership = task.memberships?.find((m) => m.project.gid === gid);
  const stage = field(task, "Stage");
  const evidence = field(task, "Evidence")?.text_value?.trim() || null;
  return {
    gid: task.gid,
    name: task.name,
    project,
    section: membership?.section?.name ?? null,
    sectionGid: membership?.section?.gid ?? null,
    notes: task.notes ?? "",
    ref: task.ref ?? null,
    exerciseCount: task.exerciseCount ?? null,
    completed: task.completed,
    completedAt: task.completed_at,
    dueOn: task.due_on ?? (task.due_at ? dateIn(new Date(task.due_at), timeZone()) : null),
    dueAt: task.due_at ?? null,
    startOn: task.start_on ?? (task.start_at ? dateIn(new Date(task.start_at), timeZone()) : null),
    startAt: task.start_at ?? null,
    milestone: task.resource_subtype === "milestone",
    url: task.permalink_url,
    stage: stage?.enum_value?.name ?? null,
    phase: field(task, "Phase")?.display_value ?? null,
    type: field(task, "Type")?.display_value ?? null,
    hours: field(task, "Hours")?.number_value ?? 0,
    evidence: evidence && /^https?:\/\//.test(evidence) ? evidence : null,
    stageOptions: stage?.enum_options?.filter((o) => o.enabled !== false).map((o) => o.name) ?? [],
  };
}

/** Every task in a project, open and done. */
export async function allTasks(key: ProjectKey): Promise<TaskView[]> {
  const tasks = await listTasks(key);
  return tasks.map((t) => toView(t, key));
}
