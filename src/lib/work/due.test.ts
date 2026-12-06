import { test } from "node:test";
import assert from "node:assert/strict";
import { dueWork, type WorkItem } from "./work.ts";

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

test("dueWork keeps the owner's open work due by tomorrow, earliest first", () => {
  const due = dueWork(
    [
      item({ gid: "1", name: "Tomorrow", dueOn: "2026-12-05" }),
      item({ gid: "2", name: "Late", dueOn: "2026-11-12" }),
      item({ gid: "3", name: "Review", kind: "milestone", dueOn: "2026-12-04" }),
      item({ gid: "4", name: "Today", dueOn: "2026-12-04" }),
      item({ gid: "5", name: "Done", dueOn: "2026-12-01", completed: true }),
      item({ gid: "6", name: "Team launch", kind: "milestone", dueOn: "2026-12-03", mine: false }),
      item({ gid: "7", name: "Whenever" }),
      item({ gid: "8", name: "Saturday", dueOn: "2026-12-06" }),
    ],
    "2026-12-04",
  );
  assert.deepEqual(
    due.map((i) => i.name),
    ["Late", "Review", "Today", "Tomorrow"],
  );
});

test("dueWork is empty when nothing is due", () => {
  assert.deepEqual(dueWork([item({ dueOn: "2026-12-10" })], "2026-12-04"), []);
});
