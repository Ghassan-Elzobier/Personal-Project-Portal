import { test } from "node:test";
import assert from "node:assert/strict";
import type { SessionLog } from "../../life/gym/progress.ts";
import { addDays } from "../../dates/week.ts";
import { snapshot, TODAY } from "../test-snapshot.ts";
import { gymLighterWeek } from "./gym-lighter-week.ts";

// Made-up training: three sessions a week.
const FIVE_WEEKS = [35, 33, 30, 28, 26, 23, 21, 19, 16, 14, 12, 9, 7, 5, 2];
const THREE_WEEKS = [21, 19, 16, 14, 12, 9, 7, 5, 2];
const sessions = (daysAgo: number[], hardLastTwo: boolean): SessionLog[] =>
  daysAgo.map((n, i) => ({
    day: addDays(TODAY, -n),
    workout: "A",
    finished: true,
    feel: hardLastTwo && i >= daysAgo.length - 2 ? 2 : 4,
    notes: "",
  }));
const run = (s: SessionLog[], lighterWeek: string | null = null, today = TODAY) =>
  gymLighterWeek.propose(snapshot({ today, gym: { sessions: s, sets: [], lighterWeek, missing: [] } }));

test("when the deload check says a lighter week is due, the card offers this week", () => {
  const card = run(sessions(FIVE_WEEKS, true));
  assert.equal(card?.text, "A lighter week could do you good: half the sets, the same weight. Take it this week?");
  assert.equal(
    card?.why,
    "Your last two sessions felt hard. After 4 weeks or more of training, a lighter week helps you recover.",
  );
  assert.deepEqual(card?.actionArgs, { day: TODAY });
  assert.equal(card?.expiresAt, "2026-11-23", "next Monday");
  assert.equal(card?.subject, TODAY);
});

test("midweek, the card still stands for this week only", () => {
  const card = run(
    sessions(
      FIVE_WEEKS.map((n) => n - 2).filter((n) => n > 0),
      true,
    ),
    null,
    "2026-11-18",
  );
  assert.equal(card?.expiresAt, "2026-11-23");
  assert.equal(card?.subject, TODAY);
});

test("sessions that felt fine, under four weeks of training, or no gym read stay quiet", () => {
  assert.equal(run(sessions(FIVE_WEEKS, false)), null);
  assert.equal(run(sessions(THREE_WEEKS, true)), null);
  assert.equal(gymLighterWeek.propose(snapshot()), null);
});
