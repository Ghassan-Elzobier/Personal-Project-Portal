import { test } from "node:test";
import assert from "node:assert/strict";
import { inLighterWeek, LIGHTER_WHY, lighterWeekDue, planTarget, progressionSets } from "./deload.ts";
import { target, type SessionLog, type SetLog } from "./progress.ts";
import { workout, type Prescription } from "./program.ts";

// Made-up training: a session every two or three days.
const TODAY = "2026-11-16"; // a Monday

const DAY_MS = 86_400_000;
const back = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);

/** Finished sessions on these many days before today, rated `feel` (the last two can differ). */
function sessions(daysAgo: number[], feel: (i: number) => number | null = () => 4): SessionLog[] {
  return daysAgo.map((n, i) => ({ day: back(n), workout: "A", finished: true, feel: feel(i), notes: "" }));
}

/** Five weeks of training, three sessions a week. */
const FIVE_WEEKS = [35, 33, 30, 28, 26, 23, 21, 19, 16, 14, 12, 9, 7, 5, 2];
/** Three weeks of training. */
const THREE_WEEKS = [21, 19, 16, 14, 12, 9, 7, 5, 2];

const set = (day: string, exercise: string, kg: number, reps: number, position = 1): SetLog => ({
  day,
  workout: "A",
  exercise,
  position,
  kg,
  reps,
  rir: 2,
});

/** A lift that climbs every session. */
const climbing = (exercise: string, days: number[]) => days.map((n, i) => set(back(n), exercise, 60 + i * 2.5, 6));
/** A lift that held at the same weight and reps for its last three sessions. */
const holding = (exercise: string, days: number[]) =>
  days.map((n, i) => set(back(n), exercise, Math.min(60 + i * 2.5, 70), 5));

test("a lighter week is due after four weeks of training when the last two sessions felt hard", () => {
  const s = sessions(FIVE_WEEKS, (i) => (i >= FIVE_WEEKS.length - 2 ? 2 : 4));
  assert.equal(lighterWeekDue(s, [], TODAY), "Your last two sessions felt hard.");
});

test("one hard session, or two unrated ones, is not enough", () => {
  assert.equal(
    lighterWeekDue(
      sessions(FIVE_WEEKS, (i) => (i === FIVE_WEEKS.length - 1 ? 1 : 4)),
      [],
      TODAY,
    ),
    null,
  );
  assert.equal(
    lighterWeekDue(
      sessions(FIVE_WEEKS, () => null),
      [],
      TODAY,
    ),
    null,
  );
});

test("a lighter week is due after four weeks when two main lifts held for two sessions running", () => {
  const s = sessions(FIVE_WEEKS);
  const lifts = [...holding("bench", FIVE_WEEKS.slice(0, 7)), ...holding("back-squat", FIVE_WEEKS.slice(0, 7))];
  assert.equal(lighterWeekDue(s, lifts, TODAY), "Two main lifts have held for two sessions running.");
});

test("one stalled lift, or two that still climb, is not enough", () => {
  const s = sessions(FIVE_WEEKS);
  assert.equal(
    lighterWeekDue(s, [...holding("bench", FIVE_WEEKS), ...climbing("back-squat", FIVE_WEEKS)], TODAY),
    null,
  );
  assert.equal(
    lighterWeekDue(s, [...climbing("bench", FIVE_WEEKS), ...climbing("back-squat", FIVE_WEEKS)], TODAY),
    null,
  );
});

test("a lift that is not a main lift does not count towards a stall", () => {
  const s = sessions(FIVE_WEEKS);
  assert.equal(lighterWeekDue(s, [...holding("bench", FIVE_WEEKS), ...holding("cable-fly", FIVE_WEEKS)], TODAY), null);
});

test("not due under four weeks of training, however hard it felt", () => {
  const s = sessions(THREE_WEEKS, (i) => (i >= THREE_WEEKS.length - 2 ? 1 : 4));
  assert.equal(lighterWeekDue(s, [], TODAY), null);
});

test("a 7-day break restarts the count: not due within four weeks after it", () => {
  // Training for weeks, then a week off, then three weeks back.
  const days = [60, 58, 56, 54, 52, 50, 48, 46, 44, 42, 40, 38, 36, 34, 32, 30, ...THREE_WEEKS];
  const s = sessions(days, (i) => (i >= days.length - 2 ? 2 : 4));
  assert.equal(lighterWeekDue(s, [], TODAY), null);
  // Without the break it would be due.
  const steady = sessions([...FIVE_WEEKS], (i) => (i >= FIVE_WEEKS.length - 2 ? 2 : 4));
  assert.notEqual(lighterWeekDue(steady, [], TODAY), null);
});

test("not due while on a break now, nor within four weeks of the last lighter week", () => {
  const hard = (days: number[]) => sessions(days, (i) => (i >= days.length - 2 ? 2 : 4));
  // Last session eight days ago: a break is already rest.
  assert.equal(lighterWeekDue(hard(FIVE_WEEKS.map((n) => n + 6)), [], TODAY), null);
  // A lighter week three weeks ago.
  assert.equal(lighterWeekDue(hard(FIVE_WEEKS), [], TODAY, back(21)), null);
  // This week's lighter week is already on.
  assert.equal(lighterWeekDue(hard(FIVE_WEEKS), [], TODAY, TODAY), null);
  // A lighter week five weeks ago, with four weeks of training since: due again.
  assert.notEqual(lighterWeekDue(hard(FIVE_WEEKS), [], TODAY, back(35)), null);
});

test("the lighter week runs Monday to Sunday", () => {
  assert.equal(inLighterWeek(TODAY, TODAY), true);
  assert.equal(inLighterWeek(back(-6), TODAY), true);
  assert.equal(inLighterWeek(back(-7), TODAY), false);
  assert.equal(inLighterWeek(back(1), TODAY), false);
  assert.equal(inLighterWeek(TODAY, null), false);
});

const items = (key: string): Prescription[] => workout(key)!.blocks.flatMap((b) => b.items);

/** History that earns a step on every lift: each set at the top of its range. */
function earned(p: Prescription, day: string): SetLog[] {
  const top = p.reps[1];
  return Array.from({ length: p.sets }, (_, i) => ({
    day,
    workout: "A",
    exercise: p.exercise,
    position: i + 1,
    kg: p.exercise === "pull-up" ? 0 : 40,
    reps: top,
    rir: p.rir,
  }));
}

test("in the lighter week every weighted lift has half the sets, no step up, no more weight and one more rep in reserve", () => {
  const all = [...items("A"), ...items("B"), ...items("C")].filter((p) => p.scheme !== "power");
  for (const p of all) {
    const history = earned(p, back(5));
    const normal = target(p, history, false, TODAY);
    const t = planTarget(p, history, false, TODAY, TODAY);
    assert.equal(t.sets.length, Math.ceil(p.sets / 2), p.exercise);
    assert.notEqual(t.change, "up", p.exercise);
    assert.equal(t.rir, normal.rir + 1, p.exercise);
    assert.equal(t.why, LIGHTER_WHY, p.exercise);
    const last = Math.max(...history.map((s) => s.kg ?? 0));
    for (const s of t.sets) if (s.kg !== null) assert.ok(s.kg <= last, `${p.exercise} ${s.kg} > ${last}`);
  }
});

test("assisted lifts keep the same help in the lighter week rather than losing some", () => {
  const p = items("B").find((x) => x.exercise === "pull-up")!;
  const history = earned(p, back(5)).map((s) => ({ ...s, kg: -30 }));
  assert.equal(target(p, history, false, TODAY).change, "up");
  const t = planTarget(p, history, false, TODAY, TODAY);
  assert.deepEqual(
    t.sets.map((s) => s.kg),
    [-30, -30],
  );
});

test("the week after, the target is worked out as if the lighter-week sets were not there", () => {
  const p = items("A").find((x) => x.exercise === "back-squat")!;
  const lighter = back(7);
  // A normal session before the lighter week earned a step; the lighter sessions were easy sets at that weight.
  const normal = earned(p, back(9)).map((s) => ({ ...s, kg: 80 }));
  const easy = [
    set(back(5), p.exercise, 80, p.reps[0], 1),
    set(back(5), p.exercise, 80, p.reps[0], 2),
    set(back(3), p.exercise, 80, p.reps[0] - 2, 1),
  ];
  const history = [...normal, ...easy];
  assert.deepEqual(planTarget(p, history, false, TODAY, lighter), target(p, normal, false, TODAY));
  assert.deepEqual(progressionSets(history, lighter, TODAY), normal);
  // During the week the lighter sets still count, so the next lighter session reads them.
  assert.equal(progressionSets(history, lighter, back(2)).length, history.length);
});

test("outside a lighter week the plan is unchanged", () => {
  const p = items("A")[0];
  const history = earned(p, back(5));
  assert.deepEqual(planTarget(p, history, false, TODAY, null), target(p, history, false, TODAY));
  assert.deepEqual(planTarget(p, history, false, TODAY, back(35)), target(p, history, false, TODAY));
});
