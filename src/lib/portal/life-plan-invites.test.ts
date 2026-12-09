import { test } from "node:test";
import assert from "node:assert/strict";
import { holdsTime, lifeBlocks } from "./life-plan.ts";
import { buildState, type LifeRaw } from "../life/state.ts";
import { DEFAULT_PROFILE } from "../life/profile.ts";
import type { Block } from "./schedule.ts";

const profile = {
  ...DEFAULT_PROFILE,
  body: { sex: "male", birthYear: 1997, heightCm: 180 },
  gym: { ...DEFAULT_PROFILE.gym, days: [1, 3, 5], start: 405, minutes: 65 },
  routine: { ...DEFAULT_PROFILE.routine, cooks: [{ weekday: 5, start: 1020 }] },
};
const raw: LifeRaw = {
  profile,
  weights: [],
  plans: [],
  meals: [],
  batches: [],
  ratings: [],
  lastHad: {},
  stock: [],
  products: [],
  sessions: [],
  sets: [],
};
const week = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"];
const event = (start: number, end: number, invite?: Block["invite"]): Block => ({
  id: `g-${start}`,
  source: "google",
  title: "Example meeting",
  date: "2026-11-15",
  start,
  end,
  url: "",
  editable: false,
  invite,
});

test("an invite not said yes or maybe to shows but holds no time", () => {
  assert.equal(holdsTime(event(600, 660)), true);
  assert.equal(holdsTime(event(600, 660, "tentative")), true);
  assert.equal(holdsTime(event(600, 660, "needsAction")), false);
  assert.equal(holdsTime(event(600, 660, "declined")), false);
});

test("lunch stays put over a declined or unanswered invite, and moves for an accepted one", () => {
  const s = buildState(raw, "2026-11-14");
  const lunch = s.profile.routine.lunch;
  const at = (invite?: Block["invite"]) =>
    lifeBlocks(s, week, [event(lunch - 30, lunch + 60, invite)]).blocks.find(
      (b) => b.id === "plan-2026-11-15:meal:lunch",
    )!.start;
  assert.equal(at("declined"), lunch);
  assert.equal(at("needsAction"), lunch);
  assert.notEqual(at(), lunch);
});
