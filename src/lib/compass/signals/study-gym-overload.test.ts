import { test } from "node:test";
import assert from "node:assert/strict";
import type { Block } from "../../portal/schedule.ts";
import { snapshot, TODAY } from "../test-snapshot.ts";
import { HEAVY_MINUTES, studyGymOverload } from "./study-gym-overload.ts";

// A made-up week: Monday 16 Nov to Sunday 22 Nov. Tuesday is a gym day.
const TUE = "2026-11-17";
const WED = "2026-11-18";
const at = (h: number, m = 0) => h * 60 + m;
const study = (id: string, date: string, start: number, end: number, over: Partial<Block> = {}): Block => ({
  id: `${id}:${date}`,
  source: "asana",
  title: `Example study ${id}`,
  date,
  start,
  end,
  url: `/tasks?task=${id}`,
  editable: true,
  taskGid: id,
  ...over,
});
const gym = (date: string, start = at(18)): Block => ({
  id: `plan-${date}:gym`,
  source: "plan",
  title: "Gym",
  date,
  start,
  end: start + 60,
  url: "/life/gym",
  editable: false,
  kind: "gym",
});
// Tuesday: 2 h in the morning and 2 h in the afternoon, 4 h in all, and the gym at 18:00.
const heavyTuesday = [study("t1", TUE, at(9), at(11)), study("t2", TUE, at(13), at(15)), gym(TUE)];
const run = (blocks: Block[], now = at(10)) =>
  studyGymOverload.propose(snapshot({ now, study: { blocks, kept: { logs: [], lastDay: "2026-11-22" } } }));

test("a heavy study day beside the gym offers its last study block a lighter day", () => {
  // Today (Monday) is free from now; tomorrow is the heavy day.
  const card = run([...heavyTuesday, study("t0", TODAY, at(10), at(20), { editable: false })]);
  assert.equal(
    card?.text,
    "Tomorrow has 4 h of study and a gym session. Move Example study t2 to 18 Nov at 09:00 to lighten it?",
  );
  assert.equal(card?.why, "4 h of study is planned on 17 Nov, beside the gym at 18:00. 18 Nov has room and no gym.");
  assert.deepEqual(card?.actionArgs, { source: "asana", id: "t2", date: WED, start: at(9), duration: 120 });
  assert.deepEqual(card?.evidenceIds, [`t2:${TUE}`, `plan-${TUE}:gym`]);
  assert.equal(card?.expiresAt, WED);
});

test("the free time skips what is already on the lighter day, calendar events included", () => {
  const event: Block = { ...study("e1", WED, at(9), at(12)), source: "google", title: "Example event" };
  const card = run([...heavyTuesday, study("t0", TODAY, at(10), at(20), { editable: false }), event]);
  assert.equal(card?.actionArgs.date, WED);
  assert.equal(card?.actionArgs.start, at(12));
});

test("just under the threshold, or with no gym that day, it stays quiet", () => {
  const short = [study("t1", TUE, at(9), at(11)), study("t2", TUE, at(13), at(14, 45)), gym(TUE)];
  assert.ok(105 + 120 < HEAVY_MINUTES);
  assert.equal(run(short), null, "3 h 45 of study");
  assert.equal(run(heavyTuesday.filter((b) => b.source !== "plan")), null, "no gym");
  assert.equal(studyGymOverload.propose(snapshot()), null, "no schedule");
});

test("study that has already started today does not count, and done blocks don't either", () => {
  const today = [study("t1", TODAY, at(9), at(11)), study("t2", TODAY, at(13), at(15)), gym(TODAY)];
  assert.equal(run(today, at(9, 30)), null, "the morning block is under way: 2 h left");
  assert.ok(run(today, at(8)), "before it starts, 4 h are ahead");
  const done = [study("t1", TUE, at(9), at(11), { completed: true }), ...heavyTuesday.slice(1)];
  assert.equal(run(done), null);
});

test("no movable block, or no lighter day with room, stays quiet", () => {
  const fixed = heavyTuesday.map((b) => ({ ...b, editable: false }));
  assert.equal(run(fixed), null);
  // Every other day has the gym.
  const days = ["2026-11-16", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"];
  assert.equal(run([...heavyTuesday, ...days.map((d) => gym(d, at(23)))]), null);
});
