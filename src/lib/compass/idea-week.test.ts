import { test } from "node:test";
import assert from "node:assert/strict";
import { ideaFitsWeek } from "./idea.ts";

// The evening's batch is read the next morning (vercel.json: reflect in the evening,
// collect the next morning). Made-up days: 2026-12-09 is a Wednesday, 2026-12-13 a Sunday.

test("Given an idea sent on a Wednesday evening, When it is read on Thursday morning, Then it is still that week's idea", () => {
  assert.equal(ideaFitsWeek("2026-12-09", "2026-12-10"), true);
});

test("Given an idea sent on Sunday evening, When it is read on Monday morning, Then it no longer fits: its week is over", () => {
  assert.equal(ideaFitsWeek("2026-12-13", "2026-12-14"), false);
});

test("Given a batch that waited a day, When it is read two mornings later in the next week, Then its idea is dropped", () => {
  assert.equal(ideaFitsWeek("2026-12-12", "2026-12-14"), false);
  assert.equal(ideaFitsWeek("2026-12-12", "2026-12-13"), true);
});
