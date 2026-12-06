import { test } from "node:test";
import assert from "node:assert/strict";
import { toPlan } from "./to-plan.ts";
import type { TaskView } from "./data.ts";

// To plan lists open tasks with no time, and open tasks whose only slot ended
// before the viewed week and has passed, marked with the date they were missed.
// Made-up tasks; the week of Monday 16 November 2026 in London.

const TZ = "Europe/London";
const WEEK = { weekStartsAt: new Date("2026-11-16T00:00:00Z"), now: new Date("2026-11-16T09:30:00Z"), timeZone: TZ };

const task = (over: Partial<TaskView> = {}): TaskView => ({
  gid: "t1",
  name: "Example reading",
  project: "pmpp",
  section: null,
  sectionGid: null,
  notes: "",
  ref: null,
  exerciseCount: null,
  completed: false,
  completedAt: null,
  dueOn: null,
  dueAt: null,
  startOn: null,
  startAt: null,
  milestone: false,
  url: "https://example.test/t1",
  stage: null,
  phase: null,
  type: null,
  hours: 0,
  evidence: null,
  stageOptions: [],
  ...over,
});

const slot = (dueAt: string) => ({ dueAt, dueOn: dueAt.slice(0, 10) });

test("an open task whose slot ended before the week is listed, missed on the slot's date", () => {
  const [row] = toPlan([task(slot("2026-11-13T18:00:00Z"))], WEEK);
  assert.equal(row?.gid, "t1");
  assert.equal(row?.missedOn, "2026-11-13");
  assert.equal(row?.dueOn, "2026-11-13");
});

test("a slot in or after the week stays on the grid, not To plan", () => {
  const rows = toPlan(
    [task({ gid: "a", ...slot("2026-11-16T07:00:00Z") }), task({ gid: "b", ...slot("2026-11-24T10:00:00Z") })],
    WEEK,
  );
  assert.deepEqual(rows, []);
});

test("completed tasks and milestones are never listed", () => {
  const rows = toPlan(
    [
      task({ gid: "done", completed: true }),
      task({ gid: "done-missed", completed: true, ...slot("2026-11-13T18:00:00Z") }),
      task({ gid: "milestone", milestone: true }),
      task({ gid: "milestone-missed", milestone: true, ...slot("2026-11-13T18:00:00Z") }),
    ],
    WEEK,
  );
  assert.deepEqual(rows, []);
});

test("no time means listed, with no missedOn", () => {
  const [row] = toPlan([task({ dueOn: "2026-11-20" })], WEEK);
  assert.equal(row?.dueOn, "2026-11-20");
  assert.equal("missedOn" in (row ?? {}), false);
});

test("viewing a later week does not call this week's coming slot missed", () => {
  const next = { ...WEEK, weekStartsAt: new Date("2026-11-23T00:00:00Z") };
  const rows = toPlan([task({ gid: "later-today", ...slot("2026-11-16T15:00:00Z") })], next);
  assert.deepEqual(rows, []);
});

test("the list keeps its order: earliest date first, no date last", () => {
  const rows = toPlan(
    [
      task({ gid: "none" }),
      task({ gid: "fri", ...slot("2026-11-20T10:00:00Z"), dueAt: null }),
      task({ gid: "missed", ...slot("2026-11-12T10:00:00Z") }),
    ],
    WEEK,
  );
  assert.deepEqual(
    rows.map((r) => r.gid),
    ["missed", "fri", "none"],
  );
});
