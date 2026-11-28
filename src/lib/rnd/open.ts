/**
 * Opening a build's pull request under the owner's account (scripts/rnd-open.mjs), for
 * R&D build and for `@claude` on an issue.
 *
 * Claude pushes its branch and writes what the pull request should say into
 * .rnd-pr/ (or .claude-pr/). A job of its own, on a fresh runner Claude never touched, opens it with
 * the owner's token. What Claude wrote is data from a session that read web-sourced
 * text, so it is checked here before it goes anywhere.
 */

/** The longest title kept: GitHub shows about this much in a list. */
export const TITLE_MAX = 120;
/** The longest description kept, well under GitHub's 65,536 characters. */
export const BODY_MAX = 60_000;

/** The branch Claude pushed for this proposal, if its name is one R&D build gives: claude/rnd-<issue>-<short-name>. */
export function branchFor(issue: number, raw: string): string | null {
  const name = raw.trim();
  return new RegExp(`^claude/rnd-${issue}-[a-z0-9][a-z0-9-]{0,60}$`).test(name) ? name : null;
}

/** The title: its first line, on one line, cut to TITLE_MAX. Null when there is none. */
export function titleOf(raw: string): string | null {
  const line = (raw.split("\n").find((l) => l.trim()) ?? "").replace(/\s+/g, " ").trim();
  if (!line) return null;
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1).trimEnd()}…` : line;
}

const ATTRIBUTION = /^\s*(co-authored-by:.*|.*generated (with|by) \[?claude code.*)$/i;

/**
 * The description: cut to BODY_MAX, without AI attribution lines (AGENTS.md), and
 * ending with "Closes #<issue>" so merging it closes the proposal.
 */
export function bodyOf(raw: string, issue: number): string {
  const closes = `Closes #${issue}`;
  const lines = raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((l) => !ATTRIBUTION.test(l));
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (lines.length && lines[lines.length - 1].trim() === closes) lines.pop();
  let text = lines.join("\n").trimEnd();
  const room = BODY_MAX - closes.length - 3; // the blank line between, and the last newline
  if (text.length > room) text = `${text.slice(0, room - 1).trimEnd()}…`;
  return text ? `${text}\n\n${closes}\n` : `${closes}\n`;
}

/**
 * Which build asked for the pull request: R&D build (rnd-build.yml) names its own
 * branch, claude/rnd-<issue>-<short-name>; an `@claude` build (claude.yml) pushes
 * the branch the Claude action made for the run, claude/issue-<issue>-<when>.
 */
export type Build = "rnd" | "claude";

/**
 * The branch to open, if it is one this build may open. An `@claude` build's must
 * also be the very branch the action reported for this run (`pushed`), so Claude
 * can't name another one.
 */
export function branchOf(build: Build, issue: number, raw: string, pushed = ""): string | null {
  if (build === "rnd") return branchFor(issue, raw);
  const name = raw.trim();
  if (!name || name !== pushed.trim()) return null;
  return new RegExp(`^claude/issue-${issue}-[a-z0-9][a-z0-9-]{0,60}$`).test(name) ? name : null;
}

/** gh, run with one token and nothing else from the job's environment; `input` goes to its stdin. */
export type Gh = (args: string[], token: string, input?: string) => { ok: boolean; out: string; err: string };

export interface OpenRequest {
  build: Build;
  /** The issue that started the run, from the event: never from what Claude wrote. */
  issue: number;
  /** owner/name. */
  repo: string;
  /** What Claude wrote into its hand-over folder; null where a file is missing. */
  files: { branch: string | null; title: string | null; body: string | null };
  /** The branch the Claude action reported for this run (an `@claude` build only). */
  pushed?: string;
  /** The owner's token (OWNER_PR_TOKEN), used only to create the pull request. */
  ownerToken: string;
  /** The job's own token: it checks the branch and comments on the issue. */
  commentToken: string;
}

export interface OpenOutcome {
  ok: boolean;
  /** The pull request's link, when one is open. */
  url: string | null;
  /** What happened, for the log and the job summary. */
  lines: string[];
}

/** The "Create PR" link a build left before pull requests opened under the owner's account. */
export function createLink(repo: string, branch: string, title: string, body: string): string {
  const q = (s: string) => encodeURIComponent(s);
  // A long description doesn't fit in a link: GitHub then fills in the commits instead.
  const text = q(body).length <= 6000 ? body : (body.trimEnd().split("\n").pop() ?? "");
  return `https://github.com/${repo}/compare/main...${branch}?quick_pull=1&title=${q(title)}&body=${q(text)}`;
}

/**
 * Opens the pull request a build asked for, under the owner's account, and
 * comments its link on the issue. Opens nothing when the build asked for none, or
 * named a branch it may not open. When the branch is fine but opening fails, the
 * issue gets the "Create PR" link instead.
 */
export function openPullRequest(req: OpenRequest, gh: Gh): OpenOutcome {
  const { build, issue: n, repo, files } = req;
  const lines: string[] = [];
  const done = (ok: boolean, url: string | null = null): OpenOutcome => ({ ok, url, lines });
  const check = req.commentToken || req.ownerToken;
  const comment = (body: string, what: string) => {
    if (!req.commentToken) return;
    const said = gh(
      ["api", "-X", "POST", `repos/${repo}/issues/${n}/comments`, "-f", `body=${body}`],
      req.commentToken,
    );
    if (!said.ok) lines.push(`#${n}: ${what}, but the comment on the issue failed: ${said.err.slice(0, 200)}`);
  };

  if (files.branch === null) {
    lines.push(`#${n}: Claude asked for no pull request, so there is nothing to open.`);
    return done(true);
  }
  const branch = branchOf(build, n, files.branch, req.pushed);
  if (!branch) {
    const shape = build === "rnd" ? `claude/rnd-${n}-<short-name>` : `the claude/issue-${n}-… branch this run pushed`;
    lines.push(`#${n}: the branch Claude named, '${files.branch.trim().slice(0, 80)}', isn't ${shape}.`);
    return done(false);
  }
  const title = titleOf(files.title ?? "");
  if (!title) {
    lines.push(`#${n}: Claude wrote no title for the pull request of '${branch}'.`);
    return done(false);
  }
  const body = bodyOf(files.body ?? "", n);
  if (!gh(["api", `repos/${repo}/git/ref/heads/${branch}`, "--jq", ".ref"], check).ok) {
    lines.push(`#${n}: Claude named '${branch}', but no such branch was pushed.`);
    return done(false);
  }
  const fallback = (why: string) => {
    lines.push(why);
    comment(
      `Built on \`${branch}\`, but the pull request couldn't open under the owner's account: ` +
        `[Create PR](${createLink(repo, branch, title, body)})`,
      "the link to open it by hand is ready",
    );
    return done(false);
  };

  if (!req.ownerToken)
    return fallback(
      `#${n}: the OWNER_PR_TOKEN secret is missing, so the pull request can't open under the owner's account. ` +
        `'${branch}' is pushed: open its pull request by hand, and add the secret (docs/FACTORY.md, setup step 11).`,
    );
  const [ownerName] = repo.split("/");
  const already = gh(
    [
      "api",
      `repos/${repo}/pulls?state=open&head=${ownerName}:${encodeURIComponent(branch)}`,
      "--jq",
      ".[0].html_url // empty",
    ],
    req.ownerToken,
  );
  let url = already.ok ? already.out : "";
  if (url) lines.push(`#${n}: '${branch}' already has a pull request open: ${url}`);
  else {
    const made = gh(
      ["api", "-X", "POST", `repos/${repo}/pulls`, "--input", "-", "--jq", ".html_url"],
      req.ownerToken,
      JSON.stringify({ title, head: branch, base: "main", body }),
    );
    if (!made.ok || !made.out)
      return fallback(`#${n}: GitHub refused the pull request for '${branch}': ${made.err.slice(0, 300)}`);
    url = made.out;
    lines.push(`#${n}: opened ${url} under the owner's account.`);
  }
  comment(`Built: ${url}`, "the pull request is open");
  return done(true, url);
}
