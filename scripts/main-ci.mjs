// What CI says about main, for the scripts that keep main green and the pull
// requests behind it moving (scripts/main-health.mjs, scripts/ci-triage.mjs,
// scripts/rnd.mjs). The rules are in src/lib/ci/main-health.ts. Needs gh signed in.
import { spawnSync } from "node:child_process";
import { MAIN_BROKEN_LABEL } from "../src/lib/ci/main-health.ts";

/** gh, throwing with its error when it fails. Pass a token to act with it and nothing else from this environment. */
export function gh(args, input, token) {
  const env = token
    ? { PATH: process.env.PATH, HOME: process.env.HOME, GH_TOKEN: token, GH_PROMPT_DISABLED: "1" }
    : undefined;
  const r = spawnSync("gh", args, { encoding: "utf8", input, env, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${(r.stderr ?? "").trim()}`);
  return (r.stdout ?? "").trim();
}

/** A failed run's log with the job, step and timestamp taken off each line ("job<TAB>step<TAB>time text" -> "text"). */
export function failedLog(repo, runId) {
  return gh(["run", "view", String(runId), "--repo", repo, "--log-failed"])
    .split("\n")
    .map((line) => line.replace(/^[^\t]*\t[^\t]*\t\S+\s?/, ""))
    .join("\n");
}

/** One page of a REST list. */
const api = (path) => JSON.parse(gh(["api", path]) || "null");

/** CI's finished runs on main (pushes and the nightly run), newest first. */
export function mainRuns(repo) {
  const page = api(`repos/${repo}/actions/workflows/ci.yml/runs?branch=main&status=completed&per_page=30`);
  return (page?.workflow_runs ?? [])
    .filter((r) => r.event === "push" || r.event === "schedule")
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** The latest CI run on a pull request's head commit, or null. */
export function pullRequestRun(repo, sha) {
  const page = api(`repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&event=pull_request&per_page=5`);
  return (page?.workflow_runs ?? []).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
}

/** An issue's or pull request's comments, oldest first (the first hundred). */
export const comments = (repo, n) => api(`repos/${repo}/issues/${n}/comments?per_page=100`) ?? [];

/** The open issue that says main is broken (its labels and comment bodies with it), or null. */
export function brokenIssue(repo) {
  const issues = (api(`repos/${repo}/issues?labels=${MAIN_BROKEN_LABEL}&state=open&per_page=10`) ?? [])
    .filter((i) => !i.pull_request)
    .sort((a, b) => a.number - b.number);
  const issue = issues[0];
  if (!issue) return null;
  return {
    number: issue.number,
    labels: (issue.labels ?? []).map((l) => l.name),
    bodies: [issue.body ?? "", ...comments(repo, issue.number).map((c) => c.body ?? "")],
  };
}
