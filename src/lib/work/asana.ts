import "server-only";
import { cache } from "react";
import {
  workAsanaBase,
  workAsanaMyProjectGid,
  workAsanaPortfolioGid,
  workAsanaProjectGids,
  workAsanaToken,
  workAsanaWorkspaceGid,
} from "../config/env";
import {
  datesProblem,
  fromAsana,
  isGid,
  isMine,
  missingFrom,
  portfolioProblem,
  privateProjectProblem,
  projectsMissingFrom,
  projectMilestone,
  type AsanaWorkTask,
  type WorkItem,
  type WorkKind,
  type WorkProject,
  type WorkSection,
} from "./work";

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
// projects WORK_ASANA_PROJECTS names, or their sections. The one wider read, which
// the owner chose: colleagues' milestones in those same projects, for the
// timeline, never changed. And one wider write, also the owner's choice: their own
// open work is added to their private project (WORK_ASANA_MY_PROJECT) as well, the
// same task in both places, never copied and never taken out; and every project
// they have open work in is added to their portfolio (WORK_ASANA_PORTFOLIO), whose
// projects then count as allowed too. Both only ever add.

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
  startOn: string | null;
  dueOn: string | null;
  notes: string | null;
  projectGid: string | null;
  /** A section of that project, or null for its default. */
  sectionGid: string | null;
};
export type WorkChange = {
  name?: string;
  startOn?: string | null;
  dueOn?: string | null;
  completed?: boolean;
  /** Moves it into this section of an allowed project. */
  sectionGid?: string;
};

export type WorkTracker = {
  /** The owner's open tasks and milestones. */
  listMine(): Promise<WorkItem[]>;
  /** Colleagues' open milestones in the allowed projects, read only, for the timeline. */
  projectMilestones(): Promise<WorkItem[]>;
  /**
   * The projects new work may go into, with their sections, and the allowed ones
   * Asana would not open (moved, deleted or no longer shared), by gid.
   */
  projects(): Promise<{ projects: WorkProject[]; leftOut: string[] }>;
  /** One of the owner's own tasks or milestones, read fresh; refuses anything else. */
  get(gid: string): Promise<WorkItem>;
  add(input: NewWork): Promise<WorkItem>;
  update(gid: string, change: WorkChange): Promise<WorkItem>;
  /**
   * Adds the owner's open work that isn't in their private project yet to it, from
   * a fresh listMine. Null when no private project is set.
   */
  gather(items: WorkItem[]): Promise<Gathered | null>;
};

export type Gathered = {
  /** The private project, when one is set: how many tasks went in, and how many wait for the next run. */
  project: string | null;
  added: number;
  left: number;
  /** Tasks Asana refused to add to it (no edit right on the task, say): skipped, so the rest still go in. */
  refused: number;
  /** The portfolio, when one is set: how many projects went in. */
  portfolio: string | null;
  projectsAdded: number;
  /** Why the portfolio could not be read or filled, when it could not; the private project is gathered regardless. */
  portfolioError: string | null;
};

const FIELDS = [
  "name",
  "resource_subtype",
  "start_on",
  "due_on",
  "completed",
  "permalink_url",
  "assignee.gid",
  "workspace.gid",
  "memberships.project.gid",
  "memberships.project.name",
  "memberships.section.gid",
  "memberships.section.name",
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

/**
 * Who the token belongs to, for reads: asked once per request (React.cache, never
 * shared between requests), so a page that lists the owner's work and the team's
 * milestones asks Asana once. Changes call me() and read it live.
 */
const meOnce = cache(me);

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

/** Every open task a /tasks query finds, page by page. */
async function openTasks(filter: Record<string, string>): Promise<AsanaWorkTask[]> {
  const tasks: AsanaWorkTask[] = [];
  let offset: string | null = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    const query = new URLSearchParams({
      ...filter,
      // Only open tasks: Asana returns those not completed since now.
      completed_since: "now",
      limit: String(PAGE),
      opt_fields: FIELDS,
    });
    if (offset) query.set("offset", offset);
    const page = await answer<{ data: AsanaWorkTask[]; next_page?: { offset?: unknown } | null }>(`/tasks?${query}`);
    tasks.push(...page.data);
    offset = typeof page.next_page?.offset === "string" ? page.next_page.offset : null;
    if (!offset) break;
  }
  return tasks;
}

const NOT_ALLOWED = "New work can only go into the projects set up for the portal.";

/** Asana's answer for something the token can't open: forbidden, or not found. */
const noAccess = (e: unknown): e is WorkAsanaError => e instanceof WorkAsanaError && [403, 404].includes(e.status);

const WORKSPACE_CLOSED =
  "Asana won't show your tasks in the work workspace. Check that the token's account is still a member of it, and that WORK_ASANA_WORKSPACE_GID is its gid.";

/** Marks an allowed project Asana would not open, so projects() can name it. */
const LEFT_OUT = "left out";

/** The owner's private project, checked live to be in the work workspace and private. Null when unset. */
async function myProject(workspace: string): Promise<{ gid: string; name: string } | null> {
  const gid = workAsanaMyProjectGid();
  if (!gid) return null;
  const p = await call<{ gid?: unknown; name?: unknown; workspace?: { gid?: unknown }; privacy_setting?: unknown }>(
    `/projects/${gid}?opt_fields=name,workspace.gid,privacy_setting`,
  );
  const problem = privateProjectProblem(p, workspace);
  if (problem) throw new WorkAsanaError(problem, 403);
  return { gid, name: typeof p.name === "string" ? p.name : "your private project" };
}

const PORTFOLIO_FAILED = "Your portfolio could not be read. Check its gid and that your Asana plan has portfolios.";
/** The status of a portfolio set up wrongly (portfolioProblem), whose own message says what to change. */
const PORTFOLIO_PROBLEM = 409;

/** Keeps a message that says what to do (a set-up problem, a busy or unreachable Asana); anything else is the general one. */
const portfolioMessage = (e: unknown) =>
  e instanceof WorkAsanaError && [PORTFOLIO_PROBLEM, 401, 429, 503].includes(e.status) ? e.message : PORTFOLIO_FAILED;

/** The owner's portfolio, checked live to be in the work workspace and not public, with its projects. Null when unset. */
async function myPortfolio(workspace: string): Promise<{ gid: string; name: string; projects: string[] } | null> {
  const gid = workAsanaPortfolioGid();
  if (!gid) return null;
  const p = await call<{ name?: unknown; workspace?: { gid?: unknown }; public?: unknown }>(
    `/portfolios/${gid}?opt_fields=name,workspace.gid,public`,
  );
  const problem = portfolioProblem(p, workspace);
  if (problem) throw new WorkAsanaError(problem, PORTFOLIO_PROBLEM);
  const items = await call<{ gid?: unknown; resource_type?: unknown }[]>(
    `/portfolios/${gid}/items?opt_fields=resource_type&limit=100`,
  );
  const projects = items.filter((i) => i.resource_type === "project" && isGid(i.gid)).map((i) => i.gid as string);
  return { gid, name: typeof p.name === "string" ? p.name : "your portfolio", projects };
}

/**
 * The portfolio, or why it could not be read, so its failure never stops the rest.
 * Read once per request (React.cache, never shared between requests): the page's
 * read asks for it in projects(), the milestones and gather.
 */
const portfolioOrError = cache(
  async (workspace: string): Promise<{ portfolio: Awaited<ReturnType<typeof myPortfolio>>; error: string | null }> => {
    try {
      return { portfolio: await myPortfolio(workspace), error: null };
    } catch (e) {
      return { portfolio: null, error: portfolioMessage(e) };
    }
  },
);

/** At most this many project reads at once, as Asana advises. */
const AT_ONCE = 10;

/** Runs `run` on each of `list`, at most AT_ONCE at a time, answers in order. */
async function eachAtMost<T, R>(list: T[], run: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await run(list[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, worker));
  return out;
}

/**
 * The projects the portal may add work to and read team milestones from: those
 * WORK_ASANA_PROJECTS names, then the portfolio's, leaving out the private project
 * (it is the gathering place, not a team project). Each is still checked live to
 * be in the work workspace where it is used.
 */
async function allowedGids(workspace: string): Promise<string[]> {
  // A portfolio that can't be read (a plan without portfolios, a wrong gid) only
  // loses its projects here; gather reports the problem.
  const fromPortfolio = (await portfolioOrError(workspace)).portfolio?.projects ?? [];
  const mine = workAsanaMyProjectGid();
  return [...new Set([...workAsanaProjectGids(), ...fromPortfolio])].filter((gid) => gid !== mine);
}

/** At most this many tasks are added in one run, so a first run stays within a request; the next run adds the rest. */
const GATHER_MAX = 40;

/**
 * A project's name and workspace, read once per request (React.cache, never shared
 * between requests): the timeline checks each allowed project in projectMilestones
 * and again in projects().
 */
const projectRead = cache((gid: string) =>
  call<{ gid?: unknown; name?: unknown; workspace?: { gid?: unknown } }>(
    `/projects/${gid}?opt_fields=name,workspace.gid`,
  ),
);

/** An allowed project, checked live to be in the work workspace; refuses anything else. */
async function allowedProject(gid: string, workspace: string): Promise<{ gid: string; name: string }> {
  // Checked live too, so a gid set for the wrong workspace never takes work there.
  if (!(await allowedGids(workspace)).includes(gid)) throw new WorkAsanaError(NOT_ALLOWED, 403);
  const p = await projectRead(gid);
  if (p.workspace?.gid !== workspace || !isGid(p.gid) || typeof p.name !== "string")
    throw new WorkAsanaError(NOT_ALLOWED, 403);
  return { gid: p.gid, name: p.name };
}

/** The project a section belongs to, which must be an allowed one. */
async function sectionsProject(sectionGid: string, workspace: string): Promise<string> {
  if (!isGid(sectionGid)) throw new WorkAsanaError(NOT_ALLOWED, 403);
  const section = await call<{ project?: { gid?: unknown } | null }>(`/sections/${sectionGid}?opt_fields=project.gid`);
  const projectGid = section.project?.gid;
  if (!isGid(projectGid)) throw new WorkAsanaError(NOT_ALLOWED, 403);
  await allowedProject(projectGid, workspace);
  return projectGid;
}

export const asanaTracker: WorkTracker = {
  async listMine() {
    const { workspace } = settings();
    // Both start together: the tasks query asks for "me", so it doesn't wait for the
    // gid, which only filters the answer. Who the token is still speaks first when both fail.
    const [who, read] = await Promise.allSettled([meOnce(), openTasks({ assignee: "me", workspace })]);
    if (who.status === "rejected") throw who.reason;
    const owner = who.value;
    if (read.status === "rejected") {
      // The token can't see the workspace's tasks at all: say so, rather than "not in your work Asana".
      if (noAccess(read.reason)) throw new WorkAsanaError(WORKSPACE_CLOSED, read.reason.status);
      throw read.reason;
    }
    const tasks = read.value;
    return tasks.map((t) => fromAsana(t, owner, workspace)).filter((i): i is WorkItem => i !== null);
  },

  async projectMilestones() {
    const { workspace } = settings();
    const [owner, allowed] = await Promise.all([meOnce(), allowedGids(workspace)]);
    const read = await eachAtMost(allowed, async (gid): Promise<AsanaWorkTask[]> => {
      try {
        await allowedProject(gid, workspace);
      } catch {
        return []; // Not in the work workspace: left out, never read.
      }
      try {
        return await openTasks({ project: gid });
      } catch (e) {
        if (noAccess(e)) return []; // Asana won't open its tasks: left out, as projects() says.
        throw e;
      }
    });
    const found = new Map<string, WorkItem>();
    for (const task of read.flat()) {
      const item = projectMilestone(task, owner, workspace);
      if (item) found.set(item.gid, item);
    }
    return [...found.values()];
  },

  async projects() {
    const { workspace } = settings();
    const allowed = await allowedGids(workspace);
    const found = await Promise.all(
      allowed.map(async (gid): Promise<WorkProject | typeof LEFT_OUT | null> => {
        try {
          const p = await projectRead(gid);
          // A project from another workspace is left out, so a mistyped gid can't open a door.
          if (p.workspace?.gid !== workspace || !isGid(p.gid) || typeof p.name !== "string") return null;
          const sections = await call<{ gid?: unknown; name?: unknown }[]>(`/projects/${gid}/sections?opt_fields=name`);
          return {
            gid: p.gid,
            name: p.name,
            sections: sections.filter(
              (x): x is WorkSection => isGid(x.gid) && typeof x.name === "string" && x.name !== "",
            ),
          };
        } catch (e) {
          // Moved, deleted or no longer shared: left out and named, so one lost project never stops the read.
          if (noAccess(e)) return LEFT_OUT;
          throw e;
        }
      }),
    );
    return {
      projects: found.filter((p): p is WorkProject => p !== null && p !== LEFT_OUT),
      leftOut: allowed.filter((_, i) => found[i] === LEFT_OUT),
    };
  },

  async get(gid) {
    const { workspace } = settings();
    const owner = await me();
    return shaped(await mine(gid, owner, workspace), owner, workspace);
  },

  async add(input) {
    const { workspace } = settings();
    if (input.projectGid !== null) await allowedProject(input.projectGid, workspace);
    if (input.sectionGid !== null) {
      if (input.projectGid === null || (await sectionsProject(input.sectionGid, workspace)) !== input.projectGid)
        throw new WorkAsanaError("Pick a section of the project the work goes into.", 400);
    }
    const problem = datesProblem(input.startOn, input.dueOn);
    if (problem) throw new WorkAsanaError(problem, 400);
    const owner = await me();
    // New work goes into the owner's private project too, when one is set.
    const mineGid = (await myProject(workspace))?.gid;
    const others = mineGid && mineGid !== input.projectGid ? [mineGid] : [];
    const place =
      input.projectGid === null
        ? others.length
          ? { projects: others }
          : {}
        : input.sectionGid === null
          ? { projects: [input.projectGid, ...others] }
          : {
              memberships: [
                { project: input.projectGid, section: input.sectionGid },
                ...others.map((project) => ({ project })),
              ],
            };
    const task = await call<AsanaWorkTask>(`/tasks?opt_fields=${FIELDS}`, {
      method: "POST",
      body: {
        name: input.name,
        resource_subtype: input.kind === "milestone" ? "milestone" : "default_task",
        assignee: owner,
        workspace,
        ...place,
        ...(input.dueOn ? { due_on: input.dueOn } : {}),
        ...(input.startOn ? { start_on: input.startOn } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
      },
    });
    return shaped(task, owner, workspace);
  },

  async update(gid, change) {
    const { workspace } = settings();
    const owner = await me();
    const current = shaped(await mine(gid, owner, workspace), owner, workspace);
    const body: Record<string, unknown> = {};
    if (change.name !== undefined) body.name = change.name;
    if (change.completed !== undefined) body.completed = change.completed;
    if (change.dueOn !== undefined || change.startOn !== undefined) {
      const dueOn = change.dueOn !== undefined ? change.dueOn : current.dueOn;
      // Clearing the due day clears the start day too, unless a start day was asked for.
      let startOn = change.startOn !== undefined ? change.startOn : current.startOn;
      if (dueOn === null && change.startOn === undefined) startOn = null;
      const problem = datesProblem(startOn, dueOn);
      if (problem) throw new WorkAsanaError(problem, 400);
      body.due_on = dueOn;
      body.start_on = startOn;
    }
    if (change.sectionGid !== undefined) {
      await sectionsProject(change.sectionGid, workspace);
      await call(`/sections/${change.sectionGid}/addTask`, { method: "POST", body: { task: gid } });
    }
    if (Object.keys(body).length === 0) return shaped(await mine(gid, owner, workspace), owner, workspace);
    const task = await call<AsanaWorkTask>(`/tasks/${gid}?opt_fields=${FIELDS}`, { method: "PUT", body });
    return shaped(task, owner, workspace);
  },

  async gather(items) {
    const { workspace } = settings();
    const [project, read] = await Promise.all([myProject(workspace), portfolioOrError(workspace)]);
    const portfolio = read.portfolio;
    let portfolioError = read.error;
    if (!project && !portfolio && !portfolioError) return null;
    let added = 0;
    let left = 0;
    let refused = 0;
    if (project) {
      const missing = missingFrom(items, project.gid);
      const now = missing.slice(0, GATHER_MAX);
      for (const item of now) {
        try {
          await call(`/tasks/${item.gid}/addProject`, { method: "POST", body: { project: project.gid } });
          added++;
        } catch (e) {
          // One task Asana won't let the token change must not stop every task after it, on every run.
          if (!noAccess(e)) throw e;
          refused++;
        }
      }
      left = missing.length - now.length;
    }
    let projectsAdded = 0;
    if (portfolio) {
      try {
        for (const gid of projectsMissingFrom(items, portfolio.projects, project?.gid ?? null).slice(0, GATHER_MAX)) {
          await call(`/portfolios/${portfolio.gid}/addItem`, { method: "POST", body: { item: gid } });
          projectsAdded++;
        }
      } catch (e) {
        portfolioError = portfolioMessage(e);
      }
    }
    return {
      project: project?.name ?? null,
      added,
      left,
      refused,
      portfolio: portfolio?.name ?? null,
      projectsAdded,
      portfolioError,
    };
  },
};
