// One opener for both builds: R&D build's pull requests and @claude's on an issue
// open under the owner's token, from a job Claude never touches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type Gh, type OpenRequest, branchOf, createLink, openPullRequest } from "./open.ts";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

const REPO = "example/portal";
const OWNER = "owner-token";
const JOB = "job-token";

interface Call {
  args: string[];
  token: string;
  input?: string;
}

/** A fake gh: the branches that exist, and whether GitHub accepts a new pull request. */
function fakeGh(opts: { branches?: string[]; open?: string; refuse?: boolean } = {}) {
  const calls: Call[] = [];
  const gh: Gh = (args, token, input) => {
    calls.push({ args, token, input });
    const path = args.find((a) => a.startsWith("repos/")) ?? "";
    if (path.includes("/git/ref/heads/")) {
      const branch = path.split("/git/ref/heads/")[1];
      return (opts.branches ?? []).includes(branch)
        ? { ok: true, out: `refs/heads/${branch}`, err: "" }
        : { ok: false, out: "", err: "Not Found" };
    }
    if (path.includes("/pulls?")) return { ok: true, out: opts.open ?? "", err: "" };
    if (path.endsWith("/pulls"))
      return opts.refuse
        ? { ok: false, out: "", err: "Validation Failed" }
        : { ok: true, out: `https://github.com/${REPO}/pull/300`, err: "" };
    if (path.includes("/comments")) return { ok: true, out: "", err: "" };
    return { ok: false, out: "", err: `unexpected ${path}` };
  };
  return { gh, calls };
}

const request = (over: Partial<OpenRequest>): OpenRequest => ({
  build: "rnd",
  issue: 140,
  repo: REPO,
  files: { branch: "claude/rnd-140-early-pay\n", title: "Money: early pay counts once\n", body: "It does.\n" },
  ownerToken: OWNER,
  commentToken: JOB,
  ...over,
});

const created = (calls: Call[]) =>
  calls.filter((c) => c.args.includes("POST") && c.args.some((a) => a.endsWith("/pulls")));
const comments = (calls: Call[]) => calls.filter((c) => c.args.some((a) => a.endsWith("/comments")));

test("an R&D build opens under the owner's token and comments with the job's", () => {
  const { gh, calls } = fakeGh({ branches: ["claude/rnd-140-early-pay"] });
  const out = openPullRequest(request({}), gh);
  assert.equal(out.ok, true, out.lines.join("\n"));
  assert.equal(out.url, `https://github.com/${REPO}/pull/300`);
  const [made] = created(calls);
  assert.equal(made.token, OWNER);
  assert.deepEqual(JSON.parse(made.input ?? "{}"), {
    title: "Money: early pay counts once",
    head: "claude/rnd-140-early-pay",
    base: "main",
    body: "It does.\n\nCloses #140\n",
  });
  const [said] = comments(calls);
  assert.equal(said.token, JOB);
  assert.ok(said.args.includes(`body=Built: https://github.com/${REPO}/pull/300`));
  assert.ok(
    calls.every((c) => c.token === JOB || c.args.some((a) => a.includes("/pulls"))),
    "the owner's token only touches pull requests",
  );
});

test("an @claude build opens the branch this run pushed, closing the issue that started it", () => {
  const branch = "claude/issue-264-20261128-2240";
  const { gh, calls } = fakeGh({ branches: [branch] });
  const out = openPullRequest(
    request({
      build: "claude",
      issue: 264,
      pushed: branch,
      files: { branch, title: "Factory: pull requests open as the owner", body: "Done.\n\nCloses #999\n" },
    }),
    gh,
  );
  assert.equal(out.ok, true, out.lines.join("\n"));
  const [made] = created(calls);
  assert.equal(made.token, OWNER);
  const sent = JSON.parse(made.input ?? "{}");
  assert.equal(sent.head, branch);
  assert.match(sent.body, /\n\nCloses #264\n$/, "the run's own issue, whatever Claude wrote");
});

test("a missing or unexpected branch opens nothing", () => {
  const pushed = "claude/issue-264-20261128-2240";
  const cases: [string, Partial<OpenRequest>, boolean][] = [
    ["no hand-over: nothing built", { files: { branch: null, title: null, body: null } }, true],
    ["an R&D branch for another proposal", { files: { branch: "claude/rnd-139-x", title: "T", body: "" } }, false],
    ["main", { build: "claude", issue: 264, pushed, files: { branch: "main", title: "T", body: "" } }, false],
    [
      "a claude/ branch this run didn't push",
      {
        build: "claude",
        issue: 264,
        pushed,
        files: { branch: "claude/issue-264-20261101-0900", title: "T", body: "" },
      },
      false,
    ],
    [
      "the run's branch, but for another issue",
      {
        build: "claude",
        issue: 264,
        pushed: "claude/issue-263-20261128-2240",
        files: { branch: "claude/issue-263-20261128-2240", title: "T", body: "" },
      },
      false,
    ],
    [
      "no branch reported by the action",
      { build: "claude", issue: 264, pushed: "", files: { branch: pushed, title: "T", body: "" } },
      false,
    ],
    ["a named branch that was never pushed", { files: { branch: "claude/rnd-140-gone", title: "T", body: "" } }, false],
  ];
  for (const [what, over, ok] of cases) {
    const { gh, calls } = fakeGh({ branches: [pushed] });
    const out = openPullRequest(request(over), gh);
    assert.equal(out.ok, ok, what);
    assert.equal(created(calls).length, 0, what);
    assert.equal(comments(calls).length, 0, what);
    assert.ok(!calls.some((c) => c.token === OWNER), `${what}: the owner's token is never used`);
  }
});

test("when opening fails, the issue gets the Create PR link", () => {
  const branch = "claude/rnd-140-early-pay";
  for (const [what, over, refuse] of [
    ["no owner token", { ownerToken: "" }, false],
    ["GitHub refuses", {}, true],
  ] as const) {
    const { gh, calls } = fakeGh({ branches: [branch], refuse });
    const out = openPullRequest(request(over), gh);
    assert.equal(out.ok, false, what);
    const [said] = comments(calls);
    assert.equal(said?.token, JOB, what);
    const body = said.args.find((a) => a.startsWith("body=")) ?? "";
    assert.ok(body.includes(`[Create PR](https://github.com/${REPO}/compare/main...${branch}?quick_pull=1&`), what);
  }
});

test("a pull request already open is linked, not opened twice", () => {
  const { gh, calls } = fakeGh({ branches: ["claude/rnd-140-early-pay"], open: `https://github.com/${REPO}/pull/7` });
  const out = openPullRequest(request({}), gh);
  assert.equal(out.url, `https://github.com/${REPO}/pull/7`);
  assert.equal(created(calls).length, 0);
});

test("the branch rules", () => {
  assert.equal(branchOf("rnd", 140, "claude/rnd-140-early-pay\n"), "claude/rnd-140-early-pay");
  assert.equal(
    branchOf("claude", 264, " claude/issue-264-20261128-2240\n", "claude/issue-264-20261128-2240"),
    "claude/issue-264-20261128-2240",
  );
  assert.equal(branchOf("claude", 264, "claude/issue-264-x; rm -rf /", "claude/issue-264-x; rm -rf /"), null);
  assert.equal(branchOf("claude", 264, "claude/rnd-264-x", "claude/rnd-264-x"), null);
});

test("the Create PR link carries the title and a short description", () => {
  const link = createLink(REPO, "claude/rnd-140-x", "A: b", "Hi\n\nCloses #140\n");
  assert.equal(
    link,
    `https://github.com/${REPO}/compare/main...claude/rnd-140-x?quick_pull=1&title=A%3A%20b&body=Hi%0A%0ACloses%20%23140%0A`,
  );
  const long = createLink(REPO, "claude/rnd-140-x", "T", `${"z".repeat(9000)}\n\nCloses #140\n`);
  assert.ok(long.endsWith("&body=Closes%20%23140"));
});

test("@claude on an issue hands its pull request to a job on a fresh runner that opens it with the owner's token", () => {
  const workflow = read(".github/workflows/claude.yml");
  const [beforeOpen, open = ""] = workflow.split(/^ {2}open:$/m);
  const claude = beforeOpen.split(/^ {2}claude:$/m)[1] ?? "";
  // The Claude job never opens one and never sees the owner's token.
  assert.doesNotMatch(claude, /OWNER_PR_TOKEN/);
  const asked = claude.match(/--append-system-prompt '([^']+)'/)?.[1].replace(/\s+/g, " ") ?? "";
  assert.match(asked, /do not run gh pr create/);
  assert.match(
    asked,
    /On a pull request, push to its branch as usual, write nothing in \.claude-pr\/ and open nothing new/,
  );
  assert.match(claude, /\.claude-pr\/branch\.txt/);
  assert.match(claude, /^ {10}path: \.claude-pr\/\n {10}include-hidden-files: true$/m);
  assert.match(claude, /^ {6}branch: \$\{\{ steps\.claude\.outputs\.branch_name \}\}$/m);
  assert.match(read(".gitignore"), /^\.claude-pr\/$/m);
  // The open job: after the build, even a failed one, on issues only, main's own code, no Claude.
  assert.match(open, /^ {4}needs: claude$/m);
  assert.match(open, /always\(\)/);
  assert.match(open, /!github\.event\.issue\.pull_request/);
  assert.match(open, /^ {10}ref: main$/m);
  assert.match(open, /^ {10}persist-credentials: false$/m);
  assert.doesNotMatch(open, /claude-code-action|npm ci/);
  assert.match(open, /^ {10}BUILD: claude$/m);
  assert.match(open, /^ {10}ISSUE: \$\{\{ github\.event\.issue\.number \}\}$/m);
  assert.match(open, /^ {10}PUSHED_BRANCH: \$\{\{ needs\.claude\.outputs\.branch \}\}$/m);
  assert.match(open, /^ {10}OWNER_TOKEN: \$\{\{ secrets\.OWNER_PR_TOKEN \}\}$/m);
  assert.match(open, /run: node --experimental-strip-types --no-warnings scripts\/rnd-open\.mjs$/m);
  assert.doesNotMatch(
    open,
    /^ +(contents|pull-requests|actions): write$/m,
    "its own token can't push or open anything",
  );
  assert.equal(workflow.match(/secrets\.OWNER_PR_TOKEN/g)?.length, 1, "the owner's token is read once");
});
