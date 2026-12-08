import { test } from "node:test";
import assert from "node:assert/strict";
import { snapshot, TODAY } from "../test-snapshot.ts";
import type { LabResult } from "../types.ts";
import { labPmppPredict } from "./lab-pmpp-predict.ts";

// Made-up results, on the renderer plan's own milestones: r-machine builds on PMPP 5,
// r-divergence on PMPP 4, r-baseline on no chapter.
const result = (over: Partial<LabResult> = {}): LabResult => ({
  gid: "b1",
  metric: "Memory bandwidth",
  gpu: "RX 5700 XT",
  on: TODAY,
  taskGid: "101",
  ref: "r-machine",
  ...over,
});
const run = (lab: LabResult[] | null) => labPmppPredict.propose(snapshot({ lab }));

test("a new result on a milestone that builds on a PMPP chapter asks for a prediction, with the chapter as a hint", () => {
  const card = run([result()]);
  assert.equal(
    card?.text,
    "You recorded Memory bandwidth for Measure each GPU's roofline. Before you look at the number: what do you expect this change does to memory traffic?",
  );
  assert.equal(
    card?.why,
    "A hint, not the answer: it builds on PMPP 5. Jot your guess down, then compare it with the result on the RX 5700 XT.",
  );
  assert.deepEqual(card?.actionArgs, { href: "/tasks?project=rendering&task=101" });
  assert.equal(card?.subject, `r-machine:${TODAY}`);
});

test("the card never holds the result's value", () => {
  const card = run([result({ metric: "SIMD efficiency", ref: "r-divergence" })]);
  assert.match(card!.text, /how many lanes stay busy\?$/);
  assert.match(card!.why, /PMPP 4/);
  assert.doesNotMatch(`${card!.text} ${card!.why}`, /GB\/s|%/);
});

test("two days old still counts; three days old is quiet", () => {
  assert.ok(run([result({ on: "2026-11-14" })]));
  assert.equal(run([result({ on: "2026-11-13" })]), null);
});

test("a milestone with no PMPP chapter, a result with no open task, or no lab stays quiet", () => {
  assert.equal(run([result({ ref: "r-baseline" })]), null);
  assert.equal(run([result({ ref: null })]), null);
  assert.equal(run([result({ ref: "pmpp-5" })]), null, "a book unit is not a lab change");
  assert.equal(run([]), null);
  assert.equal(run(null), null);
});
