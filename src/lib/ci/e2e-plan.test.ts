import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STATE_SPEC, e2ePlan, encodePlan } from "./e2e-plan.ts";

test("naming one save test signs in, then runs just that file without the other suites", () => {
  assert.deepEqual(e2ePlan(["e2e/state-gym-ramp.spec.ts"]), [
    ["--project=setup"],
    ["--project=state", "--no-deps", "e2e/state-gym-ramp.spec.ts"],
  ]);
});

test("extra flags go to the save tests' run, not to sign-in", () => {
  assert.deepEqual(e2ePlan(["--update-snapshots=changed", "e2e/state-gym-ramp.spec.ts"]), [
    ["--project=setup"],
    ["--project=state", "--no-deps", "--update-snapshots=changed", "e2e/state-gym-ramp.spec.ts"],
  ]);
  assert.deepEqual(e2ePlan(["e2e/state-fresh.spec.ts", "e2e/state-money.spec.ts", "--grep", "a weigh-in"]), [
    ["--project=setup"],
    ["--project=state", "--no-deps", "e2e/state-fresh.spec.ts", "e2e/state-money.spec.ts", "--grep", "a weigh-in"],
  ]);
});

test("no files, other specs, or a mix run exactly as given, in one run", () => {
  for (const args of [
    [],
    ["--update-snapshots=changed"],
    ["e2e/pages.spec.ts"],
    ["e2e/state-gym-ramp.spec.ts", "e2e/pages.spec.ts"],
    ["--update-snapshots=changed", "e2e/visual.spec.ts", "e2e/state-connected-money.spec.ts"],
    // A flag's value is not a file: this grep still runs everything.
    ["--grep", "e2e/state-fresh.spec.ts"],
    // Picking a project is the caller's own choice.
    ["--project=state", "e2e/state-fresh.spec.ts"],
    ["--project", "state", "e2e/state-fresh.spec.ts"],
  ])
    assert.deepEqual(e2ePlan(args), [args], JSON.stringify(args));
});

test("the save-test pattern is the one playwright.config.ts uses", () => {
  const config = readFileSync(new URL("../../../playwright.config.ts", import.meta.url), "utf8");
  const found = /^const STATE = \/(.+)\/;$/m.exec(config);
  assert.ok(found, "playwright.config.ts names the save tests in a STATE pattern");
  assert.equal(STATE_SPEC.source, found[1]);
});

test("the plan reaches the script as counted, NUL-ended arguments", () => {
  assert.equal(
    encodePlan([["--project=setup"], ["--grep", "a b"]]),
    ["1", "--project=setup", "2", "--grep", "a b", ""].join("\0"),
  );
  assert.equal(encodePlan([[]]), "0\0");
});
