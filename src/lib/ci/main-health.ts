// Keeping main green, and the pull requests behind it moving. When CI fails on
// main, every pull request fails with it, since each one is tested merged into
// main: on 10 December one date-bound database test went red on main and held
// twelve pull requests for a week, while the CI fixer spent its tries on each of
// them and nothing told the owner. So (.github/workflows/ci-triage.yml):
//
//   - a failure on main opens one `main-broken` issue and hands it to Claude for
//     a fix pull request (scripts/main-health.mjs);
//   - a pull request that fails only the way main does is pointed at that issue,
//     and the fixer leaves it alone (scripts/ci-triage.mjs);
//   - when main is green again, every pull request that failed that way is
//     brought up to date with it, so its CI runs again on its own;
//   - R&D pauses while the issue is open (scripts/rnd.mjs).
//
// Pure, so it is tested; the I/O is in the scripts.

export const MAIN_BROKEN_LABEL = "main-broken";

/** In each comment that hands a broken main to Claude, so the tries can be counted. */
export const MAIN_FIX_MARKER = "<!-- main-fix -->";

/** In the comment on a pull request that failed the way main does, once per head commit. */
export const sameAsMainMarker = (headSha: string) => `<!-- same-as-main:${headSha} -->`;

/** In the comment that brings a pull request up to date once main is green, so the tries can be counted. */
export const RETEST_MARKER = "<!-- main-retest -->";

export const MAX_MAIN_FIX_ATTEMPTS = 2;
export const MAX_RETESTS = 2;

/** The branch a fix for a broken main is built on, so a second run can see one is open. */
export const mainFixBranchPrefix = (issue: number) => `claude/fix-main-${issue}-`;

const PLAYWRIGHT = /\[([\w-]+)\] › ([^\s:]+)(?::\d+:\d+)? › (.+?)(?:\s+\(\d+(?:\.\d+)?m?s\))?\s*─*\s*$/;

/**
 * The tests a failed run names, written the same way whichever commit failed them:
 * pgTAP and end-to-end test titles, TypeScript errors by file and code, lint rules,
 * files with format problems. Two runs that fail in the same way give the same
 * list. Line numbers, timings and the runner's paths are left out, since they
 * move between commits. Empty when nothing in the log names a test.
 */
export function failureSignature(log: string): string[] {
  const found = new Set<string>();
  for (const raw of log.split("\n")) {
    const line = raw.replace(/\/home\/runner\/work\/[^/\s]+\/[^/\s]+\//g, "").trim();
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^# Failed test \d+: "(.*)"$/))) found.add(`database: ${m[1]}`);
    else if ((m = line.match(/^not ok \d+ - (.+)$/))) found.add(`database: ${m[1]}`);
    else if ((m = line.match(PLAYWRIGHT))) found.add(`e2e: [${m[1]}] ${m[2]} › ${m[3].trim()}`);
    else if ((m = line.match(/([\w./@-]+\.tsx?)\(\d+,\d+\): error (TS\d+)/))) found.add(`types: ${m[1]} ${m[2]}`);
    else if ((m = line.match(/^\d+:\d+\s+error\s+.*?\s{2,}([@\w/-]+)$/))) found.add(`lint: ${m[1]}`);
    else if ((m = line.match(/^\[warn\] (\S+\.\w+)$/))) found.add(`format: ${m[1]}`);
  }
  return [...found].sort();
}

/**
 * Whether a pull request's failure is main's, not its own: everything it fails,
 * main fails too. A pull request that also fails something else has a problem of
 * its own, and is fixed as usual.
 */
export function failsLikeMain(pr: string[], main: string[]): boolean {
  if (pr.length === 0 || main.length === 0) return false;
  const onMain = new Set(main);
  return pr.every((s) => onMain.has(s));
}

/** Whether to hand a broken main to Claude: not when the owner took it, a fix is open, or the tries are spent. */
export function shouldFixMain(input: { labels: string[]; attempts: number; fixOpen: boolean }): boolean {
  if (input.labels.includes("no-autofix") || input.fixOpen) return false;
  return input.attempts < MAX_MAIN_FIX_ATTEMPTS;
}

export type Retest = "claude" | "dependabot" | "owner";

/**
 * How a pull request that failed only because main did gets tested again. Re-running
 * its old run would test the old main (a pull request is tested as its merge with
 * main at the time), so it needs a new commit: on the owner's own claude/ branches
 * Claude merges main in and pushes (only its push starts CI); Dependabot rebases its
 * own when asked; anything else, or once the tries are spent, is the owner's.
 */
export function retestRoute(input: {
  branch: string;
  sameRepo: boolean;
  author: string;
  labels: string[];
  attempts: number;
}): Retest {
  if (input.labels.includes("no-autofix") || input.attempts >= MAX_RETESTS) return "owner";
  if (input.branch.startsWith("dependabot/") && input.author === "dependabot[bot]") return "dependabot";
  if (input.sameRepo && input.branch.startsWith("claude/")) return "claude";
  return "owner";
}

/** Why R&D is not run now, or null: it pauses on its schedule while main is broken, since all it builds would fail. */
export function mainBrokenPause(event: string, brokenIssue: number | null): string | null {
  if (event !== "schedule" || brokenIssue === null) return null;
  return `main is failing CI (#${brokenIssue}), so every pull request would fail with it; R&D starts again once it passes`;
}

/** The pull request numbers a dispatched run was asked to bring up to date ("12,13"). */
export function parseRetest(input: string): number[] {
  return [
    ...new Set(
      input
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^\d+$/.test(s))
        .map(Number)
        .filter((n) => n > 0),
    ),
  ];
}
