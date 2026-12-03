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
  memberships: [{ project: { name: "Example project" } }],
  ...over,
});

const item = (over: Partial<WorkItem>): WorkItem => ({
  gid: "1",
  name: "Example",
  kind: "task",
  dueOn: null,
  completed: false,
  projects: [],
  url: null,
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
    dueOn: "2026-11-18",
    completed: false,
    projects: ["Example project"],
    url: "https://app.asana.com/0/0/501",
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
      memberships: [{ project: { name: "A" } }, { project: { name: "A" } }, { project: null }],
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
