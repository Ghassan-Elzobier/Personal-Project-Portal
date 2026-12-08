import { test } from "node:test";
import assert from "node:assert/strict";
import { attention, snapshot } from "../test-snapshot.ts";
import { jobNextStep } from "./job-next-step.ts";

const action = (gid: string, on: string | null, next = "send a follow-up") => ({
  gid,
  company: "Example Ltd",
  next_action: next,
  next_action_on: on,
});
const jobs = (...actions: ReturnType<typeof action>[]) =>
  snapshot({ attention: attention({ jobs: { actions, unplanned: 0 } }) });

test("a next step planned for today makes a card", () => {
  const card = jobNextStep.propose(jobs(action("r1", "2026-11-16")));
  assert.equal(card?.text, "Next for Example Ltd: send a follow-up. Make a little time for it today?");
  assert.equal(card?.why, "You planned it for today.");
  assert.deepEqual(card?.actionArgs, { href: "/jobs?view=applications&role=r1" });
});

test("the earliest step planned on or before today comes first, with its day", () => {
  const card = jobNextStep.propose(jobs(action("r1", "2026-11-15"), action("r2", "2026-11-12")));
  assert.deepEqual(card?.evidenceIds, ["r2"]);
  assert.equal(card?.why, "You planned it for 12 Nov.");
  assert.equal(card?.subject, "r2:2026-11-12");
});

test("a step planned for tomorrow, or undated, stays quiet", () => {
  assert.equal(jobNextStep.propose(jobs(action("r1", "2026-11-17"), action("r2", null))), null);
  assert.equal(jobNextStep.propose(snapshot({ attention: attention({ jobs: null }) })), null);
});
