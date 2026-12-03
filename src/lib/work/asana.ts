import "server-only";
import { workAsanaBase, workAsanaProjectGids, workAsanaToken, workAsanaWorkspaceGid } from "../config/env";
import { fromAsana, isGid, isMine, type AsanaWorkTask, type WorkItem, type WorkKind, type WorkProject } from "./work";

// The only module that talks to the work Asana. Everything else asks the
// WorkTracker below, so when this moves behind another service (a work portal's
// own endpoint, say) only this file changes. The token never leaves the server:
// this module imports "server-only", so a client component importing it fails the
// build. Nothing it reads is stored; each call goes to Asana and back.
//
// Scope: the token's owner, in the one configured workspace. Reads ask Asana for
// tasks assigned to "me" in that workspace, and every change first reads the task
// and refuses unless it is assigned to the owner and in that workspace
// (./work.ts, isMine). New tasks are assigned to the owner, and go only into the
// projects WORK_ASANA_PROJECTS names.

export class WorkAsanaError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type NewWork = {
  name: string;
  kind: WorkKind;
  dueOn: string | null;
  notes: string | null;
  projectGid: string | null;
};
export type WorkChange = { name?: string; dueOn?: string | null; completed?: boolean };

export type WorkTracker = {
  /** The owner's open tasks and milestones. */
  listMine(): Promise<WorkItem[]>;
  /** The projects new work may go into. */
  projects(): Promise<WorkProject[]>;
  add(input: NewWork): Promise<WorkItem>;
  update(gid: string, change: WorkChange): Promise<WorkItem>;
};

const FIELDS = [
  "name",
  "resource_subtype",
  "due_on",
  "completed",
  "permalink_url",
  "assignee.gid",
  "workspace.gid",
  "memberships.project.name",
].join(",");

/** Whether the work Asana is set up on this deployment. */
export function workAsanaConfigured(): boolean {
  return workAsanaToken() !== null && workAsanaWorkspaceGid() !== null;
}

function settings() {
  const token = workAsanaToken();
  const workspace = workAsanaWorkspaceGid();
  if (!token || !workspace) throw new WorkAsanaError("The work Asana is not set up on this portal yet.", 500);
  return { token, workspace };
}

/** Asana's whole answer: data, and next_page on a list. */
async function answer<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const { token } = settings();
  let res: Response;
  try {
    res = await fetch(`${workAsanaBase()}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify({ data: init.body }) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new WorkAsanaError("Asana could not be reached. Try again in a minute.", 503);
  }
  // Asana's own error text can name tasks and projects, so it is never passed on:
  // these messages can end up in public bug reports.
  if (res.status === 401)
    throw new WorkAsanaError("Asana refused the work token. Make a new one and set it again.", 401);
  if (res.status === 403 || res.status === 404) throw new WorkAsanaError("That is not in your work Asana.", res.status);
  if (res.status === 429) throw new WorkAsanaError("Asana is busy. Try again in a minute.", 429);
  if (!res.ok) throw new WorkAsanaError(`Asana answered '${res.status}'. Try again in a minute.`, res.status);
  return (await res.json()) as T;
}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  return (await answer<{ data: T }>(path, init)).data;
}

async function me(): Promise<string> {
  const user = await call<{ gid?: unknown }>("/users/me?opt_fields=gid");
  if (!isGid(user.gid)) throw new WorkAsanaError("Asana did not say who the token belongs to.", 502);
  return user.gid;
}

/** A task the owner may change, read fresh; refuses anything else. */
async function mine(gid: string, owner: string, workspace: string): Promise<AsanaWorkTask> {
  if (!isGid(gid)) throw new WorkAsanaError("That is not in your work Asana.", 404);
  const task = await call<AsanaWorkTask>(`/tasks/${gid}?opt_fields=${FIELDS}`);
  if (!isMine(task, owner, workspace))
    throw new WorkAsanaError("That is not one of your tasks in your work Asana.", 403);
  return task;
}

function shaped(task: AsanaWorkTask, owner: string, workspace: string): WorkItem {
  const item = fromAsana(task, owner, workspace);
  if (!item) throw new WorkAsanaError("Asana answered with something that is not one of your tasks.", 502);
  return item;
}

const PAGE = 100;
/** Ten pages is a thousand open tasks; past that, something is wrong. */
const MAX_PAGES = 10;

export const asanaTracker: WorkTracker = {
  async listMine() {
    const { workspace } = settings();
    const owner = await me();
    const items: WorkItem[] = [];
    let offset: string | null = null;
    for (let i = 0; i < MAX_PAGES; i++) {
      const query = new URLSearchParams({
        assignee: "me",
        workspace,
        // Only open tasks: Asana returns those not completed since now.
        completed_since: "now",
        limit: String(PAGE),
        opt_fields: FIELDS,
      });
      if (offset) query.set("offset", offset);
      const page = await answer<{ data: AsanaWorkTask[]; next_page?: { offset?: unknown } | null }>(`/tasks?${query}`);
      for (const task of page.data) {
        const item = fromAsana(task, owner, workspace);
        if (item) items.push(item);
      }
      offset = typeof page.next_page?.offset === "string" ? page.next_page.offset : null;
      if (!offset) break;
    }
    return items;
  },

  async projects() {
    const { workspace } = settings();
    const allowed = workAsanaProjectGids();
    const found = await Promise.all(
      allowed.map(async (gid) => {
        const p = await call<{ gid?: unknown; name?: unknown; workspace?: { gid?: unknown } }>(
          `/projects/${gid}?opt_fields=name,workspace.gid`,
        );
        // A project from another workspace is left out, so a mistyped gid can't open a door.
        return p.workspace?.gid === workspace && isGid(p.gid) && typeof p.name === "string"
          ? { gid: p.gid, name: p.name }
          : null;
      }),
    );
    return found.filter((p): p is WorkProject => p !== null);
  },

  async add(input) {
    const { workspace } = settings();
    if (input.projectGid !== null && !workAsanaProjectGids().includes(input.projectGid))
      throw new WorkAsanaError("New work can only go into the projects set up for the portal.", 403);
    if (input.projectGid !== null) {
      // Checked live too, so a gid set for the wrong workspace never takes work there.
      const p = await call<{ workspace?: { gid?: unknown } }>(`/projects/${input.projectGid}?opt_fields=workspace.gid`);
      if (p.workspace?.gid !== workspace)
        throw new WorkAsanaError("New work can only go into the projects set up for the portal.", 403);
    }
    const owner = await me();
    const task = await call<AsanaWorkTask>(`/tasks?opt_fields=${FIELDS}`, {
      method: "POST",
      body: {
        name: input.name,
        resource_subtype: input.kind === "milestone" ? "milestone" : "default_task",
        assignee: owner,
        workspace,
        ...(input.projectGid ? { projects: [input.projectGid] } : {}),
        ...(input.dueOn ? { due_on: input.dueOn } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
      },
    });
    return shaped(task, owner, workspace);
  },

  async update(gid, change) {
    const { workspace } = settings();
    const owner = await me();
    await mine(gid, owner, workspace);
    const body: Record<string, unknown> = {};
    if (change.name !== undefined) body.name = change.name;
    if (change.dueOn !== undefined) body.due_on = change.dueOn;
    if (change.completed !== undefined) body.completed = change.completed;
    const task = await call<AsanaWorkTask>(`/tasks/${gid}?opt_fields=${FIELDS}`, { method: "PUT", body });
    return shaped(task, owner, workspace);
  },
};
