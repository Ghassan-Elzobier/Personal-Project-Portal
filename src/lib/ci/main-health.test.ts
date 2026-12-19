import { test } from "node:test";
import assert from "node:assert/strict";
import {
  failsLikeMain,
  failureSignature,
  mainBrokenPause,
  parseRetest,
  retestRoute,
  sameAsMainMarker,
  shouldFixMain,
} from "./main-health.ts";

// From the run that held twelve pull requests (main and #403, 14 December), after
// scripts/ci-triage.mjs has taken the job, step and timestamp off each line.
const PGTAP = [
  "/home/runner/work/Personal-Project-Portal/Personal-Project-Portal/supabase/tests/database/51_compass_push.test.sql ............ ",
  '# Failed test 35: "Given push turned on three times, off once (twice tapped) and three pushes, When the counts are read with push, Then they come back"',
  '#         have: {"sent": 3, "turned_on": 0, "turned_off": 0}',
  "# Looks like you failed 1 test of 38",
  "Failed 1/38 subtests ",
  "error running container: exit 1",
].join("\n");

const E2E = [
  "  ✘  2 [pixel-7] › e2e/tasks-view.spec.ts:7:1 › List and Board switch back and forth (6.7s)",
  "    Error: expect(page).not.toHaveURL(expected) failed",
  "  1) [pixel-7] › e2e/tasks-view.spec.ts:7:1 › List and Board switch back and forth ─────────────",
].join("\n");

test("a pgTAP failure is named by its test title, without the runner's paths", () => {
  assert.deepEqual(failureSignature(PGTAP), [
    "database: Given push turned on three times, off once (twice tapped) and three pushes, When the counts are read with push, Then they come back",
  ]);
});

test("an end-to-end failure is one entry, whether it comes from the progress line or the summary", () => {
  assert.deepEqual(failureSignature(E2E), [
    "e2e: [pixel-7] e2e/tasks-view.spec.ts › List and Board switch back and forth",
  ]);
});

test("types, lint and format failures are named by file and code, not by line", () => {
  const log = [
    "src/lib/tasks/tasks-href.test.ts(3,27): error TS2307: Cannot find module './tasks-href.ts'.",
    "/work/src/app/x.tsx",
    "  31:16  error  'browserName' is defined but never used  @typescript-eslint/no-unused-vars",
    "[warn] src/app/errors/page.tsx",
    "[warn] Code style issues found in 1 file. Run Prettier with --write to fix.",
  ].join("\n");
  assert.deepEqual(failureSignature(log), [
    "format: src/app/errors/page.tsx",
    "lint: @typescript-eslint/no-unused-vars",
    "types: src/lib/tasks/tasks-href.test.ts TS2307",
  ]);
});

test("a log that names no test has no signature", () => {
  assert.deepEqual(
    failureSignature("error running container: exit 1\n##[error]Process completed with exit code 1."),
    [],
  );
  assert.deepEqual(failureSignature(""), []);
});

test("a pull request fails like main only when everything it fails, main fails too", () => {
  const main = failureSignature(PGTAP);
  assert.equal(failsLikeMain(failureSignature(PGTAP), main), true);
  assert.equal(failsLikeMain(failureSignature(`${PGTAP}\n${E2E}`), main), false);
  assert.equal(failsLikeMain([], main), false);
  assert.equal(failsLikeMain(main, []), false);
});

test("a broken main goes to Claude twice at most, never while a fix is open or the owner took it", () => {
  const base = { labels: [] as string[], attempts: 0, fixOpen: false };
  assert.equal(shouldFixMain(base), true);
  assert.equal(shouldFixMain({ ...base, attempts: 2 }), false);
  assert.equal(shouldFixMain({ ...base, fixOpen: true }), false);
  assert.equal(shouldFixMain({ ...base, labels: ["no-autofix"] }), false);
});

test("a pull request held by main is retested by Claude, by Dependabot, or left to the owner", () => {
  const base = { branch: "claude/rnd-1-x", sameRepo: true, author: "Example", labels: [] as string[], attempts: 0 };
  assert.equal(retestRoute(base), "claude");
  assert.equal(retestRoute({ ...base, sameRepo: false }), "owner");
  assert.equal(retestRoute({ ...base, attempts: 2 }), "owner");
  assert.equal(retestRoute({ ...base, labels: ["no-autofix"] }), "owner");
  assert.equal(retestRoute({ ...base, branch: "feature/x" }), "owner");
  assert.equal(retestRoute({ ...base, branch: "dependabot/npm_and_yarn/x", author: "dependabot[bot]" }), "dependabot");
  assert.equal(retestRoute({ ...base, branch: "dependabot/npm_and_yarn/x", author: "someone" }), "owner");
});

test("R&D pauses on its schedule while main is broken, never when run by hand", () => {
  assert.match(mainBrokenPause("schedule", 12) ?? "", /#12/);
  assert.equal(mainBrokenPause("schedule", null), null);
  assert.equal(mainBrokenPause("workflow_dispatch", 12), null);
});

test("the pull requests to retest are read from the dispatch input, numbers only", () => {
  assert.deepEqual(parseRetest("385, 387,385,x,0,-1"), [385, 387]);
  assert.deepEqual(parseRetest(""), []);
});

test("the same-as-main marker names the head commit, so a pull request is told once per push", () => {
  assert.equal(sameAsMainMarker("abc123"), "<!-- same-as-main:abc123 -->");
});
