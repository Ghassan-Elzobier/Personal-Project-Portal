#!/usr/bin/env node
// When main moves, finds open pull requests that now conflict with it, or whose
// new migration now sorts at or before main's newest (the guard fails it, and a
// release would stop on it), says so, and lists the owner's own claude/ branches
// for Claude to repair. Runs from .github/workflows/pr-conflicts.yml; decisions
// are in src/lib/ci/conflicts.ts and src/lib/ci/migration-order.ts. Needs a
// checkout with full history and gh signed in.
//
//   GITHUB_REPOSITORY=o/r node --experimental-strip-types --no-warnings scripts/pr-conflicts.mjs [--dry-run]
//   writes fix=[{"pr":12,"branch":"claude/x"},{"pr":13,"branch":"claude/y","renames":"..."}] to $GITHUB_OUTPUT
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { conflictMarker, conflictedFiles, shouldResolveConflict } from "../src/lib/ci/conflicts.ts";
import { migrationOrderMarker, migrationRenames } from "../src/lib/ci/migration-order.ts";
import { parseRetest } from "../src/lib/ci/main-health.ts";

const dryRun = process.argv.includes("--dry-run");
const repo = process.env.GITHUB_REPOSITORY;
if (!repo) throw new Error("GITHUB_REPOSITORY is required.");

const run = (cmd, args, input) => spawnSync(cmd, args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 });
const gh = (args, input) => {
  const r = run("gh", args, input);
  if (r.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${(r.stderr ?? "").trim()}`);
  return (r.stdout ?? "").trim();
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const list = () =>
  JSON.parse(
    gh([
      "pr",
      "list",
      "--repo",
      repo,
      "--state",
      "open",
      "--limit",
      "50",
      "--json",
      "number,headRefName,headRefOid,isCrossRepository,mergeable,labels,comments",
    ]),
  );

// GitHub works out mergeability lazily after main moves, so wait for it.
let prs = list();
for (let i = 0; i < 12 && prs.some((p) => p.mergeable === "UNKNOWN"); i++) {
  await sleep(10_000);
  prs = list();
}

const MIGRATIONS = "supabase/migrations/";
const names = (out) =>
  (out ?? "")
    .split("\n")
    .filter((p) => p.startsWith(MIGRATIONS))
    .map((p) => p.slice(MIGRATIONS.length));
const onMain = names(run("git", ["ls-tree", "--name-only", "origin/main", MIGRATIONS]).stdout);

const fix = [];
for (const pr of prs) {
  const fetched = run("git", ["fetch", "-q", "origin", `pull/${pr.number}/head`]);
  // The migrations this pull request adds, against where it left main.
  const added =
    fetched.status === 0
      ? names(
          run("git", ["diff", "--name-only", "--diff-filter=A", "origin/main...FETCH_HEAD", "--", MIGRATIONS]).stdout,
        )
      : [];
  const renames = migrationRenames(added, onMain);
  const bodies = pr.comments.map((c) => c.body);
  const conflicting = pr.mergeable === "CONFLICTING";
  if (!conflicting && renames.length === 0) continue;

  // Migrations that now sort too early: Claude gives them the fresh names below.
  let rename = false;
  if (renames.length > 0) {
    const attempts = bodies.filter((b) => b.includes("<!-- migration-order-fix -->")).length;
    rename = shouldResolveConflict({
      branch: pr.headRefName,
      sameRepo: !pr.isCrossRepository,
      attempts,
      labels: pr.labels.map((l) => l.name),
      files: renames.map((r) => r.from),
    });
    const list = renames.map((r) => `\`${r.from}\` to \`${r.to}\``).join(", ");
    console.log(
      `#${pr.number} ${pr.headRefName}: migrations sort too early, rename ${list}${rename ? " -> Claude" : ""}`,
    );
    const marker = migrationOrderMarker(pr.headRefOid);
    if (!bodies.some((b) => b.includes(marker))) {
      const body =
        `${marker}\n${rename ? "<!-- migration-order-fix -->\n" : ""}**A migration here now sorts before one on main**, ` +
        "after another pull request merged, so the guard fails it and a release would stop on it. " +
        `Rename ${list}.\n\n` +
        (rename
          ? `Asking Claude to rename it (attempt ${attempts + 1} of 2); it pushes to this branch.`
          : "It needs a look: rename it on the branch with `git mv`, then run `npm run guard`.");
      if (dryRun) console.log(`[dry run] comment on #${pr.number}:\n${body}`);
      else gh(["pr", "comment", String(pr.number), "--repo", repo, "--body-file", "-"], body);
    }
  }
  const asRenamed = rename ? { renames: renames.map((r) => `${r.from} -> ${r.to}`).join(", ") } : {};
  if (!conflicting) {
    if (rename) fix.push({ pr: pr.number, branch: pr.headRefName, ...asRenamed });
    continue;
  }

  const merged = run("git", ["merge-tree", "--write-tree", "--name-only", "origin/main", "FETCH_HEAD"]);
  const files = fetched.status === 0 ? conflictedFiles(merged.stdout ?? "") : [];
  const marker = conflictMarker(pr.headRefOid);
  const attempts = bodies.filter((b) => b.includes("<!-- conflict-fix -->")).length;
  const resolve = shouldResolveConflict({
    branch: pr.headRefName,
    sameRepo: !pr.isCrossRepository,
    attempts,
    labels: pr.labels.map((l) => l.name),
    files,
  });
  console.log(
    `#${pr.number} ${pr.headRefName}: conflicts in ${files.join(", ") || "(unknown)"}${resolve ? " -> Claude" : ""}`,
  );
  if (resolve || rename) fix.push({ pr: pr.number, branch: pr.headRefName, ...asRenamed });
  if (bodies.some((b) => b.includes(marker))) continue;
  const body =
    `${marker}\n${resolve ? "<!-- conflict-fix -->\n" : ""}**This pull request now conflicts with main**, after another one merged. ` +
    `Conflicting files: ${files.map((f) => `\`${f}\``).join(", ") || "(could not be listed)"}.\n\n` +
    (resolve
      ? `Asking Claude to merge main in and resolve it (attempt ${attempts + 1} of 2); it pushes to this branch.`
      : "It needs a look: merge main into the branch and resolve the files above.");
  if (dryRun) console.log(`[dry run] comment on #${pr.number}:\n${body}`);
  else gh(["pr", "comment", String(pr.number), "--repo", repo, "--body-file", "-"], body);
}
// Pull requests that failed only because main did, now that main passes (scripts/main-health.mjs
// chose them and said so on each): merged with main, they are tested again.
for (const n of parseRetest(process.env.RETEST ?? "")) {
  const pr = prs.find((p) => p.number === n);
  if (!pr || fix.some((f) => f.pr === n)) continue;
  if (pr.isCrossRepository || !pr.headRefName.startsWith("claude/") || pr.labels.some((l) => l.name === "no-autofix"))
    continue;
  console.log(`#${n} ${pr.headRefName}: failed only the way main did -> Claude merges main in`);
  fix.push({ pr: n, branch: pr.headRefName });
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `fix=${JSON.stringify(fix)}\n`);
console.log(
  `${prs.filter((p) => p.mergeable === "CONFLICTING").length} conflicting, ${fix.length} handed to Claude (conflicts or migration names).`,
);
