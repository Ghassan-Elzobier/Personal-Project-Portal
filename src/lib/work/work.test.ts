import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanName,
  cleanNotes,
  fromAsana,
  groupWork,
  isMine,
  NAME_MAX,
  type AsanaWorkTask,
  type WorkItem,
} from "./work.ts";
import { datesProblem, groupByPlace, position, projectMilestone, timeline } from "./work.ts";

const ME = "111";
const WORKSPACE = "900";

const raw = (over: Partial<AsanaWorkTask> = {}): AsanaWorkTask => ({
  gid: "501",
  name: "Example task",
  resource_subtype: "default_task",
  due_on: "2026-11-18",
  completed: false,
  permalink_url: "https://app.asana.com/0/0/501",
  assignee: { gid: ME },
  workspace: { gid: WORKSPACE },
  memberships: [{ project: { gid: "601", name: "Example project" } }],
  ...over,
});

const item = (over: Partial<WorkItem>): WorkItem => ({
  gid: "1",
  name: "Example",
  kind: "task",
  startOn: null,
  dueOn: null,
  completed: false,
  projects: [],
  places: [],
  url: null,
  mine: true,
  ...over,
});

test("only a task assigned to the owner, in the work workspace, is theirs", () => {
  assert.equal(isMine(raw(), ME, WORKSPACE), true);
  assert.equal(isMine(raw({ assignee: { gid: "222" } }), ME, WORKSPACE), false);
  assert.equal(isMine(raw({ assignee: null }), ME, WORKSPACE), false);
  assert.equal(isMine(raw({ workspace: { gid: "901" } }), ME, WORKSPACE), false);
  assert.equal(isMine(raw({ workspace: null }), ME, WORKSPACE), false);
});

test("an Asana task becomes a work item, and someone else's becomes nothing", () => {
  assert.deepEqual(fromAsana(raw(), ME, WORKSPACE), {
    gid: "501",
    name: "Example task",
    kind: "task",
    startOn: null,
    dueOn: "2026-11-18",
    completed: false,
    projects: ["Example project"],
    places: [{ projectGid: "601", project: "Example project", sectionGid: null, section: null }],
    url: "https://app.asana.com/0/0/501",
    mine: true,
  });
  assert.equal(fromAsana(raw({ assignee: { gid: "222" } }), ME, WORKSPACE), null);
  assert.equal(fromAsana(raw({ gid: "not-a-gid" }), ME, WORKSPACE), null);
  assert.equal(fromAsana(raw({ name: undefined }), ME, WORKSPACE), null);
});

test("a milestone is marked as one; odd dates, links and repeated projects are cleaned", () => {
  const m = fromAsana(
    raw({
      resource_subtype: "milestone",
      due_on: "2026-02-30",
      permalink_url: "javascript:alert(1)",
      memberships: [{ project: { gid: "1", name: "A" } }, { project: { gid: "1", name: "A" } }, { project: null }],
    }),
    ME,
    WORKSPACE,
  );
  assert.equal(m?.kind, "milestone");
  assert.equal(m?.dueOn, null);
  assert.equal(m?.url, null);
  assert.deepEqual(m?.projects, ["A"]);
});

test("open work splits into milestones, overdue, this week, later and undated, earliest first", () => {
  // Wednesday 18 November 2026: the week runs to Sunday the 22nd.
  const today = "2026-11-18";
  const g = groupWork(
    [
      item({ gid: "1", name: "Late", dueOn: "2026-11-16" }),
      item({ gid: "2", name: "Today", dueOn: "2026-11-18" }),
      item({ gid: "3", name: "Sunday", dueOn: "2026-11-22" }),
      item({ gid: "4", name: "Next week", dueOn: "2026-11-23" }),
      item({ gid: "5", name: "Whenever" }),
      item({ gid: "6", name: "Done", dueOn: "2026-11-18", completed: true }),
      item({ gid: "7", name: "Launch", kind: "milestone", dueOn: "2026-12-01" }),
      item({ gid: "8", name: "Review", kind: "milestone", dueOn: "2026-11-20" }),
    ],
    today,
  );
  const names = (list: WorkItem[]) => list.map((i) => i.name);
  assert.deepEqual(names(g.milestones), ["Review", "Launch"]);
  assert.deepEqual(names(g.overdue), ["Late"]);
  assert.deepEqual(names(g.thisWeek), ["Today", "Sunday"]);
  assert.deepEqual(names(g.later), ["Next week"]);
  assert.deepEqual(names(g.undated), ["Whenever"]);
});

test("on a Sunday, this week is just today", () => {
  const g = groupWork(
    [item({ name: "Sun", dueOn: "2026-11-22" }), item({ name: "Mon", dueOn: "2026-11-23" })],
    "2026-11-22",
  );
  assert.deepEqual(
    g.thisWeek.map((i) => i.name),
    ["Sun"],
  );
  assert.deepEqual(
    g.later.map((i) => i.name),
    ["Mon"],
  );
});

test("names are one trimmed line, never empty or too long", () => {
  assert.equal(cleanName("  Write   the\nreport "), "Write the report");
  assert.equal(cleanName("   "), null);
  assert.equal(cleanName(42), null);
  assert.equal(cleanName("x".repeat(NAME_MAX)), "x".repeat(NAME_MAX));
  assert.equal(cleanName("x".repeat(NAME_MAX + 1)), null);
});

test("notes are trimmed, empty means none, and too long is refused", () => {
  assert.equal(cleanNotes("  hello "), "hello");
  assert.equal(cleanNotes(""), null);
  assert.equal(cleanNotes(undefined), null);
  assert.equal(cleanNotes(5), undefined);
  assert.equal(cleanNotes("x".repeat(5000)), undefined);
});

test("a start day comes through only with a due day on or after it, and each project keeps its section", () => {
  const t = fromAsana(
    raw({
      start_on: "2026-11-10",
      memberships: [
        { project: { gid: "601", name: "Example project" }, section: { gid: "701", name: "Doing" } },
        { project: { gid: "602", name: "Example other" }, section: null },
      ],
    }),
    ME,
    WORKSPACE,
  );
  assert.equal(t?.startOn, "2026-11-10");
  assert.deepEqual(t?.places, [
    { projectGid: "601", project: "Example project", sectionGid: "701", section: "Doing" },
    { projectGid: "602", project: "Example other", sectionGid: null, section: null },
  ]);
  assert.equal(fromAsana(raw({ start_on: "2026-11-20" }), ME, WORKSPACE)?.startOn, null);
  assert.equal(fromAsana(raw({ start_on: "2026-11-10", due_on: null }), ME, WORKSPACE)?.startOn, null);
});

test("a colleague's milestone is read only; their tasks, the owner's own and other workspaces are not", () => {
  const theirs = projectMilestone(raw({ resource_subtype: "milestone", assignee: { gid: "222" } }), ME, WORKSPACE);
  assert.equal(theirs?.mine, false);
  assert.equal(projectMilestone(raw({ resource_subtype: "milestone", assignee: null }), ME, WORKSPACE)?.mine, false);
  assert.equal(projectMilestone(raw({ assignee: { gid: "222" } }), ME, WORKSPACE), null);
  assert.equal(projectMilestone(raw({ resource_subtype: "milestone" }), ME, WORKSPACE), null);
  assert.equal(
    projectMilestone(
      raw({ resource_subtype: "milestone", assignee: { gid: "222" }, workspace: { gid: "1" } }),
      ME,
      WORKSPACE,
    ),
    null,
  );
  // A colleague's milestone never lands in the owner's own lists.
  assert.deepEqual(groupWork([theirs!], "2026-11-18").milestones, []);
  assert.deepEqual(groupByPlace([theirs!]), []);
});

test("start and due days must fit together", () => {
  assert.equal(datesProblem(null, null), null);
  assert.equal(datesProblem(null, "2026-11-18"), null);
  assert.equal(datesProblem("2026-11-18", "2026-11-18"), null);
  assert.match(datesProblem("2026-11-18", null) ?? "", /needs a due day/);
  assert.match(datesProblem("2026-11-19", "2026-11-18") ?? "", /on or before/);
});

test("work groups by project then section, earliest first, with no project last", () => {
  const place = (projectGid: string, project: string, sectionGid: string | null, section: string | null) => ({
    projectGid,
    project,
    sectionGid,
    section,
  });
  const groups = groupByPlace([
    item({ gid: "1", name: "Loose", dueOn: "2026-11-17" }),
    item({ gid: "2", name: "B later", dueOn: "2026-12-01", places: [place("2", "Beta", "21", "Next")] }),
    item({ gid: "3", name: "B soon", dueOn: "2026-11-19", places: [place("2", "Beta", "20", "Now")] }),
    item({ gid: "4", name: "A", dueOn: "2026-11-30", places: [place("1", "Alpha", null, null)] }),
    item({ gid: "5", name: "Done", completed: true, places: [place("1", "Alpha", null, null)] }),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.project, g.section, g.items.map((i) => i.name)]),
    [
      ["Alpha", null, ["A"]],
      ["Beta", "Now", ["B soon"]],
      ["Beta", "Next", ["B later"]],
      ["No project", null, ["Loose"]],
    ],
  );
});

test("the timeline starts on the Monday two weeks back, reaches the last due day, and lanes by project", () => {
  const place = { projectGid: "1", project: "Alpha", sectionGid: null, section: null };
  const t = timeline(
    [
      item({ gid: "1", name: "Bar", startOn: "2026-11-16", dueOn: "2026-11-27", places: [place] }),
      item({ gid: "2", name: "Their milestone", kind: "milestone", dueOn: "2027-02-01", places: [place], mine: false }),
      item({ gid: "3", name: "Loose", dueOn: "2026-11-20" }),
      item({ gid: "4", name: "Undated" }),
      item({ gid: "5", name: "Long ago", dueOn: "2026-01-01" }),
    ],
    "2026-11-18",
  );
  assert.equal(t.start, "2026-11-02");
  assert.equal(t.weeks, 14);
  assert.equal(t.end, "2027-02-07");
  assert.deepEqual(
    t.lanes.map((l) => [l.title, l.rows.map((r) => `${r.item.name} ${r.from}..${r.to}`)]),
    [
      ["Alpha", ["Bar 2026-11-16..2026-11-27", "Their milestone 2027-02-01..2027-02-01"]],
      ["No project", ["Loose 2026-11-20..2026-11-20"]],
    ],
  );
  assert.equal(t.undated, 1);
  assert.equal(position(t, t.start), 0);
  assert.equal(position(t, "2026-11-09"), (7 / 98) * 100);
});

test("the timeline is at least eight weeks and at most twenty-six, from a chosen Monday", () => {
  assert.equal(timeline([], "2026-11-18").weeks, 8);
  const far = timeline([item({ dueOn: "2028-01-01" })], "2026-11-18");
  assert.equal(far.weeks, 26);
  assert.equal(timeline([], "2026-11-18", "2026-12-10").start, "2026-12-07");
  assert.equal(timeline([], "2026-11-18", "nonsense").start, "2026-11-02");
});

test("gathering adds only the owner's open work that isn't in the private project yet", async () => {
  const { missingFrom } = await import("./work.ts");
  const place = (projectGid: string) => ({ projectGid, project: "P", sectionGid: null, section: null });
  const missing = missingFrom(
    [
      item({ gid: "1", places: [place("10")] }),
      item({ gid: "2", places: [place("10"), place("99")] }),
      item({ gid: "3", completed: true }),
      item({ gid: "4", mine: false }),
      item({ gid: "5" }),
    ],
    "99",
  );
  assert.deepEqual(
    missing.map((i) => i.gid),
    ["1", "5"],
  );
});

test("the private project must be in the work workspace and private", async () => {
  const { privateProjectProblem } = await import("./work.ts");
  assert.equal(privateProjectProblem({ workspace: { gid: WORKSPACE }, privacy_setting: "private" }, WORKSPACE), null);
  assert.match(
    privateProjectProblem({ workspace: { gid: WORKSPACE }, privacy_setting: "public_to_workspace" }, WORKSPACE) ?? "",
    /shared/,
  );
  assert.match(
    privateProjectProblem({ workspace: { gid: WORKSPACE }, privacy_setting: "private_to_team" }, WORKSPACE) ?? "",
    /shared/,
  );
  assert.match(
    privateProjectProblem({ workspace: { gid: "1" }, privacy_setting: "private" }, WORKSPACE) ?? "",
    /not in/,
  );
});

test("the portfolio gets each project the owner has open work in, once, but never their private project", async () => {
  const { projectsMissingFrom } = await import("./work.ts");
  const place = (projectGid: string) => ({ projectGid, project: "P", sectionGid: null, section: null });
  assert.deepEqual(
    projectsMissingFrom(
      [
        item({ gid: "1", places: [place("10"), place("99")] }),
        item({ gid: "2", places: [place("11")] }),
        item({ gid: "3", places: [place("11"), place("12")] }),
        item({ gid: "4", places: [place("13")], completed: true }),
        item({ gid: "5", places: [place("14")], mine: false }),
      ],
      ["12"],
      "99",
    ),
    ["10", "11"],
  );
});

test("the portfolio must be in the work workspace and not public", async () => {
  const { portfolioProblem } = await import("./work.ts");
  assert.equal(portfolioProblem({ workspace: { gid: WORKSPACE }, public: false }, WORKSPACE), null);
  assert.match(portfolioProblem({ workspace: { gid: WORKSPACE }, public: true }, WORKSPACE) ?? "", /public/);
  assert.match(portfolioProblem({ workspace: { gid: "1" } }, WORKSPACE) ?? "", /not in/);
});

test("by project, the private project shows only work that is in no other project", () => {
  const place = (projectGid: string, project: string) => ({ projectGid, project, sectionGid: null, section: null });
  const groups = groupByPlace(
    [
      item({ gid: "1", name: "Both", dueOn: "2026-11-17", places: [place("1", "Alpha"), place("99", "Mine")] }),
      item({ gid: "2", name: "Only mine", dueOn: "2026-11-18", places: [place("99", "Mine")] }),
    ],
    "99",
  );
  assert.deepEqual(
    groups.map((g) => [g.project, g.items.map((i) => i.name)]),
    [
      ["Alpha", ["Both"]],
      ["Mine", ["Only mine"]],
    ],
  );
});
