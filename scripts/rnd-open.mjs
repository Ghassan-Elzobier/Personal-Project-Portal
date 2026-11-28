#!/usr/bin/env node
// Opens a build's pull request under the owner's account: R&D build's
// (.github/workflows/rnd-build.yml, BUILD=rnd) and @claude's on an issue
// (.github/workflows/claude.yml, BUILD=claude).
//
// Runs in a job of its own, on a fresh runner that Claude never touched, after the
// build pushed its branch and wrote what the pull request should say into
// .rnd-pr/ or .claude-pr/ (handed over as an artifact, downloaded to PR_DIR). The
// owner's token (OWNER_TOKEN) is used for one thing, creating the pull request;
// the branch check and the issue comment go out with the job's own token
// (COMMENT_TOKEN). The rules are in src/lib/rnd/open.ts.
//
//   node --experimental-strip-types scripts/rnd-open.mjs
//
// Env: BUILD (rnd, the default, or claude), ISSUE, REPO (owner/name), PR_DIR,
// PUSHED_BRANCH (the branch the Claude action made for an @claude run),
// OWNER_TOKEN, COMMENT_TOKEN, GITHUB_STEP_SUMMARY.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openPullRequest } from "../src/lib/rnd/open.ts";

const env = process.env;
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

/** gh with the given token and nothing else from this job's environment that gh would read. */
function gh(args, token, input) {
  const r = spawnSync("gh", args, {
    encoding: "utf8",
    input,
    env: { PATH: env.PATH, HOME: env.HOME, GH_TOKEN: token, GH_PROMPT_DISABLED: "1" },
  });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

const build = env.BUILD || "rnd";
if (build !== "rnd" && build !== "claude") fail(`BUILD is '${build}', not 'rnd' or 'claude'.`);
const n = Number(env.ISSUE);
if (!Number.isInteger(n) || n <= 0) fail("ISSUE (the issue's number) is required.");
const repo = env.REPO ?? "";
if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) fail("REPO (owner/name) is required.");
const dir = env.PR_DIR ?? "pr";
const file = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : null);

const outcome = openPullRequest(
  {
    build,
    issue: n,
    repo,
    files: { branch: file("branch.txt"), title: file("title.txt"), body: file("body.md") },
    pushed: env.PUSHED_BRANCH ?? "",
    ownerToken: env.OWNER_TOKEN ?? "",
    commentToken: env.COMMENT_TOKEN ?? "",
  },
  gh,
);
for (const line of outcome.lines) {
  (outcome.ok ? console.log : console.error)(line);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${line}\n\n`);
}
process.exit(outcome.ok ? 0 : 1);
