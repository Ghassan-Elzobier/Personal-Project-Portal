import { test } from "node:test";
import assert from "node:assert/strict";
import { rampSets } from "./ramp.ts";

const barbell = { load: "barbell" as const, step: 2.5 };
const dumbbell = { load: "dumbbell" as const, step: 2 };
const benchRamp = ["the bar × 10", "50% × 5", "70% × 3", "85% × 1"];

test("a bench ramp reads in kg from a first set of 70 kg, rounded to the 2.5 kg step", () => {
  assert.deepEqual(rampSets(benchRamp, 70, barbell), ["the bar × 10", "35 kg × 5", "50 kg × 3", "60 kg × 1"]);
});

test("half steps keep their decimal", () => {
  assert.deepEqual(rampSets(benchRamp, 82.5, barbell), ["the bar × 10", "42.5 kg × 5", "57.5 kg × 3", "70 kg × 1"]);
});

test("a barbell step of 20 kg or less reads as the bar", () => {
  assert.deepEqual(rampSets(benchRamp, 40, barbell), ["the bar × 10", "the bar × 5", "27.5 kg × 3", "35 kg × 1"]);
  assert.deepEqual(rampSets(["40% × 5"], 50, { load: "barbell", step: 5 }), ["the bar × 5"]);
});

test("with no first-set weight the ramp comes back unchanged", () => {
  assert.deepEqual(rampSets(benchRamp, null, barbell), benchRamp);
  assert.deepEqual(rampSets(benchRamp, 0, barbell), benchRamp);
  assert.deepEqual(rampSets(benchRamp, -15, barbell), benchRamp);
});

test("other wording is never altered", () => {
  assert.deepEqual(rampSets(["bodyweight × 6 a side"], 20, dumbbell), ["bodyweight × 6 a side"]);
  assert.deepEqual(rampSets(["bodyweight × 6 a side"], null, dumbbell), ["bodyweight × 6 a side"]);
});

test("a dumbbell share is per dumbbell and drops the 'about'", () => {
  assert.deepEqual(rampSets(["about 50% × 8"], 20, dumbbell), ["10 kg × 8"]);
  assert.deepEqual(rampSets(["about 50% × 8"], 6, dumbbell), ["4 kg × 8"]);
});
