import { test } from "node:test";
import assert from "node:assert/strict";
import type { Block } from "../../portal/schedule.ts";
import { snapshot, TODAY } from "../test-snapshot.ts";
import { studyMissed } from "./study-missed.ts";

const at = (h: number, m = 0) => h * 60 + m;
const study = (over: Partial<Block> = {}): Block => ({
  id: `t1:${TODAY}`,
  source: "asana",
  title: "Ch 3 Example grids",
  date: TODAY,
  start: at(7),
  end: at(8),
  url: "/tasks?task=t1",
  editable: true,
  project: "Example book",
  taskGid: "t1",
  ...over,
});
const run = (blocks: Block[], now: number, logs: { taskGid: string; date: string; minutes: number }[] = []) =>
  studyMissed.propose(snapshot({ now, study: { blocks, kept: { logs, lastDay: "2026-11-22" } } }));

test("a block that passed with nothing logged is offered Today's next free time", () => {
  const card = run([study()], at(9, 20));
  assert.equal(card?.text, "Ch 3 Example grids could still have its time. There's room at 09:30. Move it there?");
  assert.equal(card?.why, "Its block today at 07:00 has passed with no session logged.");
  assert.deepEqual(card?.actionArgs, { source: "asana", id: "t1", date: TODAY, start: at(9, 30), duration: 60 });
});

test("one owed from earlier this week names its day", () => {
  const card = run([study({ id: "t1:2026-11-14", date: "2026-11-14" })], at(9, 20));
  assert.equal(card?.why, "Its block on 14 Nov at 07:00 has passed with no session logged.");
});

test("when today is full, the room is tomorrow", () => {
  const busy: Block = { ...study({ id: "e1", source: "google", title: "Example event", start: at(9), end: at(24) }) };
  assert.match(run([study(), busy], at(9, 20))!.text, /There's room tomorrow at \d\d:\d\d\./);
});

test("a block still running, logged, done, or not movable stays quiet", () => {
  assert.equal(run([study({ end: at(10) })], at(9, 30)), null, "still running");
  assert.equal(run([study()], at(9, 30), [{ taskGid: "t1", date: TODAY, minutes: at(7, 10) }]), null);
  assert.equal(run([study({ completed: true })], at(9, 30)), null);
  assert.equal(run([study({ editable: false })], at(9, 30)), null);
  assert.equal(studyMissed.propose(snapshot()), null);
});
