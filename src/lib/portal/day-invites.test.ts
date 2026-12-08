import { test } from "node:test";
import assert from "node:assert/strict";
import { yourDay } from "./day.ts";
import type { Block } from "./schedule.ts";

// A missed study block is offered the next free time. An invite not said yes or
// maybe to shows on the day, but does not take that time. Made-up tasks and events.

const TODAY = "2026-11-16";
const at = (h: number, m = 0) => h * 60 + m;

const study: Block = {
  id: "t1:2026-11-16",
  source: "asana",
  title: "Ch 3 Multidimensional grids",
  date: TODAY,
  start: at(7),
  end: at(8),
  url: "/tasks?task=t1",
  editable: true,
  project: "PMPP 5e",
  taskGid: "t1",
};
const invite = (response?: Block["invite"]): Block => ({
  id: "e1:2026-11-16",
  source: "google",
  title: "Example meeting",
  date: TODAY,
  start: at(9, 30),
  end: at(11),
  url: "https://calendar.example.test/e",
  editable: false,
  invite: response,
});
const moveFor = (other: Block) =>
  yourDay(TODAY, [study, other], null, at(9, 30), { logs: [], lastDay: "2026-11-22" }).items.find(
    (i) => i.kind === "study",
  )?.move?.label;

test("a declined or unanswered invite leaves its time free for a missed block", () => {
  assert.equal(moveFor(invite("declined")), "Move to 09:30");
  assert.equal(moveFor(invite("needsAction")), "Move to 09:30");
});

test("an accepted or maybe event still takes its time", () => {
  assert.equal(moveFor(invite()), "Move to 11:00");
  assert.equal(moveFor(invite("tentative")), "Move to 11:00");
});

test("the invite still shows on the day", () => {
  const day = yourDay(TODAY, [study, invite("declined")], null, at(9, 30), { logs: [], lastDay: "2026-11-22" });
  assert.ok(day.items.some((i) => i.key === "e1:2026-11-16"));
});
