// A made-up work Asana for the end-to-end suite, so no test ever reaches the real
// one. It answers the few calls src/lib/work/asana.ts makes, in Asana's shape:
// who the token belongs to, the open tasks assigned to them in a workspace, one
// task, a project and its sections, a project's tasks, and creating, changing and
// moving a task. Its tasks include one assigned to someone else and one in another
// workspace, which the portal must never show or change, and a colleague's
// milestone, which the timeline shows read only. POST /__lost_project puts a project Asana won't open (moved,
// deleted or no longer shared) in the portfolio, and POST /__closed_workspace closes the workspace's task list to the
// token, as Asana answers then. POST /__slow {"ms": 2000} makes it take that long to say who the token belongs to
// and to answer a /tasks read, as a slow Asana does. POST /__reset puts every task back as it started and clears the count of
// calls, which GET /__calls answers by method and path (with a /tasks read's project). Playwright starts it
// beside the app (playwright.config.ts), and scripts/e2e-env.sh points the app at it.
import { createServer } from "node:http";

const PORT = Number(process.env.FAKE_ASANA_WORK_PORT ?? 3197);
const TOKEN = process.env.WORK_ASANA_TOKEN || "e2e-made-up-work-token";

const ME = "7001";
const SOMEONE_ELSE = "7002";
const WORKSPACE = "8001";
const OTHER_WORKSPACE = "8002";
const PROJECTS = {
  9001: { gid: "9001", name: "Example Product", workspace: { gid: WORKSPACE } },
  9002: { gid: "9002", name: "Example Elsewhere", workspace: { gid: OTHER_WORKSPACE } },
  // The owner's own private project, which the portal gathers their work into.
  9003: { gid: "9003", name: "Example My Work", workspace: { gid: WORKSPACE }, privacy_setting: "private" },
  // A project the owner only gets work in when a test asks (POST /__side).
  9004: { gid: "9004", name: "Example Side Project", workspace: { gid: WORKSPACE } },
};
// The owner's own portfolio, which the portal fills with the projects they have work in.
const PORTFOLIO = { gid: "9500", name: "Example Portfolio", workspace: { gid: WORKSPACE }, public: false };
let portfolioItems = [];
// Set by POST /__no_portfolio: portfolios answer as on a plan without them.
let portfolioGone = false;
// A project in the portfolio that Asana won't open any more: every read of it answers 404 (POST /__lost_project).
const LOST_PROJECT = "9009";
// Set by POST /__closed_workspace: the owner's task list in the workspace answers 403.
let workspaceClosed = false;
// Set by POST /__slow: how long GET /users/me and GET /tasks wait before answering.
let slowMs = 0;

const SECTIONS = {
  9101: { gid: "9101", name: "Example To do", project: { gid: "9001" } },
  9102: { gid: "9102", name: "Example Doing", project: { gid: "9001" } },
  9201: { gid: "9201", name: "Example Outside", project: { gid: "9002" } },
};

// The suite's clock is pinned to Monday 16 November 2026 (e2e/env.ts).
const START = [
  { gid: "6001", name: "Example overdue report", due_on: "2026-11-12", subtype: "default_task", assignee: ME },
  {
    gid: "6002",
    name: "Example sensor check",
    start_on: "2026-11-16",
    due_on: "2026-11-19",
    subtype: "default_task",
    assignee: ME,
    section: "9102",
  },
  { gid: "6003", name: "Example design review", due_on: "2026-12-04", subtype: "milestone", assignee: ME },
  {
    gid: "6004",
    name: "Example colleague's task",
    due_on: "2026-11-17",
    subtype: "default_task",
    assignee: SOMEONE_ELSE,
  },
  {
    gid: "6005",
    name: "Example task in another workspace",
    due_on: "2026-11-17",
    subtype: "default_task",
    assignee: ME,
    workspace: OTHER_WORKSPACE,
  },
  { gid: "6006", name: "Example team launch", due_on: "2027-01-15", subtype: "milestone", assignee: SOMEONE_ELSE },
  {
    gid: "6007",
    name: "Example outside milestone",
    due_on: "2026-12-01",
    subtype: "milestone",
    assignee: SOMEONE_ELSE,
    project: "9002",
    section: "9201",
    workspace: OTHER_WORKSPACE,
  },
];

let tasks = [];
let next = 6100;
// How many calls the portal made since the last reset, by "METHOD path", so a test can see what a page load costs.
let calls = {};
const reset = () => {
  calls = {};
  portfolioItems = ["9001"];
  portfolioGone = false;
  workspaceClosed = false;
  slowMs = 0;
  tasks = START.map((t) => ({
    project: "9001",
    section: "9101",
    workspace: WORKSPACE,
    completed: false,
    start_on: null,
    extra: [],
    ...t,
  }));
};
reset();

/** A task in Asana's shape, with the fields the portal asks for. */
const shape = (t) => ({
  gid: t.gid,
  resource_type: "task",
  name: t.name,
  resource_subtype: t.subtype,
  start_on: t.start_on ?? null,
  due_on: t.due_on ?? null,
  completed: t.completed,
  permalink_url: `https://app.asana.com/0/${t.project ?? 0}/${t.gid}`,
  assignee: t.assignee ? { gid: t.assignee, resource_type: "user" } : null,
  workspace: { gid: t.workspace, resource_type: "workspace" },
  memberships: [
    ...(t.project
      ? [
          {
            project: { gid: t.project, name: PROJECTS[t.project]?.name ?? "" },
            section: t.section ? { gid: t.section, name: SECTIONS[t.section]?.name ?? "" } : null,
          },
        ]
      : []),
    // Projects it was added to later, after its first one.
    ...(t.extra ?? []).map((gid) => ({ project: { gid, name: PROJECTS[gid]?.name ?? "" }, section: null })),
  ],
});

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
};
const missing = (res) => send(res, 404, { errors: [{ message: "Not found" }] });

const readBody = (req) =>
  new Promise((resolve) => {
    let text = "";
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(text || "{}").data ?? {});
      } catch {
        resolve(null);
      }
    });
  });

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (url.pathname === "/health") return send(res, 200, { ok: true });
  if (req.method === "POST" && url.pathname === "/__reset") {
    reset();
    return send(res, 204);
  }
  if (req.method === "POST" && url.pathname === "/__side") {
    tasks.push({
      gid: "6008",
      name: "Example side task",
      start_on: null,
      due_on: "2026-12-20",
      subtype: "default_task",
      assignee: ME,
      workspace: WORKSPACE,
      project: "9004",
      extra: [],
      completed: false,
    });
    return send(res, 204);
  }
  if (req.method === "POST" && url.pathname === "/__no_portfolio") {
    portfolioGone = true;
    return send(res, 204);
  }
  if (req.method === "POST" && url.pathname === "/__lost_project") {
    if (!portfolioItems.includes(LOST_PROJECT)) portfolioItems.push(LOST_PROJECT);
    return send(res, 204);
  }
  if (req.method === "POST" && url.pathname === "/__closed_workspace") {
    workspaceClosed = true;
    return send(res, 204);
  }
  if (req.method === "POST" && url.pathname === "/__slow") {
    const body = await readBody(req);
    // An explicit bounds check (not Math.min) so CodeQL sees the delay is capped at 2 s.
    const requestedMs = Math.trunc(Number(body?.ms));
    if (requestedMs > 0 && requestedMs <= 2_000) slowMs = requestedMs;
    else slowMs = requestedMs > 2_000 ? 2_000 : 0;
    return send(res, 204);
  }
  if (req.method === "GET" && url.pathname === "/__calls") return send(res, 200, calls);
  if (!url.pathname.startsWith("/__")) {
    const project = url.pathname === "/tasks" ? url.searchParams.get("project") : null;
    const key = `${req.method} ${url.pathname}${project ? `?project=${project}` : ""}`;
    calls[key] = (calls[key] ?? 0) + 1;
  }
  if (req.method === "GET" && url.pathname === "/__portfolio") return send(res, 200, { items: portfolioItems });
  if (req.headers.authorization !== `Bearer ${TOKEN}`)
    return send(res, 401, { errors: [{ message: "Not Authorized" }] });

  if (slowMs && req.method === "GET" && (url.pathname === "/users/me" || url.pathname === "/tasks"))
    await new Promise((resolve) => setTimeout(resolve, slowMs));

  if (req.method === "GET" && url.pathname === "/users/me") return send(res, 200, { data: { gid: ME } });

  const project = /^\/projects\/(\d+)$/.exec(url.pathname);
  if (req.method === "GET" && project) {
    const p = PROJECTS[project[1]];
    return p ? send(res, 200, { data: p }) : missing(res);
  }
  if (portfolioGone && url.pathname.startsWith("/portfolios/"))
    return send(res, 402, { errors: [{ message: "Payment Required" }] });
  if (req.method === "GET" && url.pathname === `/portfolios/${PORTFOLIO.gid}`)
    return send(res, 200, { data: PORTFOLIO });
  if (req.method === "GET" && url.pathname === `/portfolios/${PORTFOLIO.gid}/items`)
    return send(res, 200, { data: portfolioItems.map((gid) => ({ gid, resource_type: "project" })) });
  if (req.method === "POST" && url.pathname === `/portfolios/${PORTFOLIO.gid}/addItem`) {
    const body = await readBody(req);
    if (!PROJECTS[body?.item]) return missing(res);
    if (!portfolioItems.includes(body.item)) portfolioItems.push(body.item);
    return send(res, 200, { data: {} });
  }
  const projectSections = /^\/projects\/(\d+)\/sections$/.exec(url.pathname);
  if (req.method === "GET" && projectSections) {
    if (!PROJECTS[projectSections[1]]) return missing(res);
    const list = Object.values(SECTIONS).filter((x) => x.project.gid === projectSections[1]);
    return send(res, 200, { data: list.map((x) => ({ gid: x.gid, name: x.name })) });
  }
  const section = /^\/sections\/(\d+)$/.exec(url.pathname);
  if (req.method === "GET" && section) {
    const x = SECTIONS[section[1]];
    return x ? send(res, 200, { data: x }) : missing(res);
  }
  const addTask = /^\/sections\/(\d+)\/addTask$/.exec(url.pathname);
  if (req.method === "POST" && addTask) {
    const x = SECTIONS[addTask[1]];
    const body = await readBody(req);
    const t = tasks.find((y) => y.gid === body?.task);
    if (!x || !t) return missing(res);
    t.project = x.project.gid;
    t.section = x.gid;
    return send(res, 200, { data: {} });
  }

  if (req.method === "GET" && url.pathname === "/tasks" && url.searchParams.get("project")) {
    const open = url.searchParams.get("completed_since") === "now";
    const gid = url.searchParams.get("project");
    const list = tasks.filter((t) => (t.project === gid || t.extra.includes(gid)) && (!open || !t.completed));
    return send(res, 200, { data: list.map(shape), next_page: null });
  }
  if (req.method === "GET" && url.pathname === "/tasks") {
    if (workspaceClosed) return send(res, 403, { errors: [{ message: "Forbidden" }] });
    const assignee = url.searchParams.get("assignee") === "me" ? ME : url.searchParams.get("assignee");
    const workspace = url.searchParams.get("workspace");
    if (!assignee || !workspace) return send(res, 400, { errors: [{ message: "assignee and workspace" }] });
    const open = url.searchParams.get("completed_since") === "now";
    const list = tasks.filter((t) => t.assignee === assignee && t.workspace === workspace && (!open || !t.completed));
    return send(res, 200, { data: list.map(shape), next_page: null });
  }

  if (req.method === "POST" && url.pathname === "/tasks") {
    const body = await readBody(req);
    if (!body || typeof body.name !== "string" || !body.workspace)
      return send(res, 400, { errors: [{ message: "name and workspace" }] });
    const membership = Array.isArray(body.memberships) ? body.memberships[0] : undefined;
    const listed = Array.isArray(body.memberships)
      ? body.memberships.map((m) => m.project)
      : Array.isArray(body.projects)
        ? body.projects
        : [];
    const projectGid = listed[0];
    if (listed.some((gid) => PROJECTS[gid]?.workspace.gid !== body.workspace))
      return send(res, 400, { errors: [{ message: "project not in workspace" }] });
    if (membership?.section && SECTIONS[membership.section]?.project.gid !== membership.project)
      return send(res, 400, { errors: [{ message: "section not in project" }] });
    if (body.start_on && !body.due_on) return send(res, 400, { errors: [{ message: "start needs due" }] });
    if (projectGid && PROJECTS[projectGid]?.workspace.gid !== body.workspace)
      return send(res, 400, { errors: [{ message: "project not in workspace" }] });
    const t = {
      gid: String(next++),
      name: body.name,
      start_on: body.start_on ?? null,
      due_on: body.due_on ?? null,
      subtype: body.resource_subtype === "milestone" ? "milestone" : "default_task",
      assignee: body.assignee === "me" ? ME : body.assignee,
      workspace: body.workspace,
      project: projectGid,
      extra: listed.slice(1),
      section:
        membership?.section ??
        (projectGid ? Object.values(SECTIONS).find((x) => x.project.gid === projectGid)?.gid : undefined),
      completed: false,
    };
    // A first project without sections (the private one) gets none.
    if (projectGid && !Object.values(SECTIONS).some((x) => x.project.gid === projectGid)) t.section = undefined;
    tasks.push(t);
    return send(res, 201, { data: shape(t) });
  }

  const addProject = /^\/tasks\/(\d+)\/addProject$/.exec(url.pathname);
  if (req.method === "POST" && addProject) {
    const t = tasks.find((x) => x.gid === addProject[1]);
    const body = await readBody(req);
    const p = PROJECTS[body?.project];
    if (!t || !p) return missing(res);
    if (p.workspace.gid !== t.workspace) return send(res, 400, { errors: [{ message: "project not in workspace" }] });
    if (t.project !== p.gid && !t.extra.includes(p.gid)) {
      if (t.project) t.extra.push(p.gid);
      else t.project = p.gid;
    }
    return send(res, 200, { data: {} });
  }

  const one = /^\/tasks\/(\d+)$/.exec(url.pathname);
  if (one) {
    const t = tasks.find((x) => x.gid === one[1]);
    if (!t) return missing(res);
    if (req.method === "GET") return send(res, 200, { data: shape(t) });
    if (req.method === "PUT") {
      const body = await readBody(req);
      if (!body) return send(res, 400, { errors: [{ message: "json" }] });
      if (typeof body.name === "string") t.name = body.name;
      const due = "due_on" in body ? body.due_on : t.due_on;
      const start = "start_on" in body ? body.start_on : t.start_on;
      if (start && (!due || start > due)) return send(res, 400, { errors: [{ message: "start after due" }] });
      if ("due_on" in body) t.due_on = body.due_on;
      if ("start_on" in body) t.start_on = body.start_on;
      if (typeof body.completed === "boolean") t.completed = body.completed;
      return send(res, 200, { data: shape(t) });
    }
  }
  return missing(res);
}).listen(PORT, () => console.log(`Fake work Asana on http://localhost:${PORT}`));
