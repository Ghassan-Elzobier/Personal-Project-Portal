import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrationOrderMarker, migrationRenames, stuckMessage, stuckMigrations } from "./migration-order.ts";

// Two pull requests built side by side once merged so that the second one's
// migration sorted before the first's, already live, and every release after
// stopped. These hold the rename that prevents it and the message that repairs it.

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const MAIN = ["20300101090000_example_a.sql", "20300102120000_example_b.sql"];

test("a pull request whose migration sorts after main's newest keeps its name", () => {
  assert.deepEqual(migrationRenames(["20300103080000_example_c.sql"], MAIN), []);
  assert.deepEqual(migrationRenames([], MAIN), []);
  assert.deepEqual(migrationRenames(["20300101000000_example_c.sql"], []), []);
});

test("a migration at or before main's newest moves to one second after it", () => {
  assert.deepEqual(migrationRenames(["20300102110000_example_c.sql"], MAIN), [
    { from: "20300102110000_example_c.sql", to: "20300102120001_example_c.sql" },
  ]);
  // The same timestamp as main's newest is too early too: the order would rest on the words.
  assert.deepEqual(migrationRenames(["20300102120000_example_a2.sql"], MAIN), [
    { from: "20300102120000_example_a2.sql", to: "20300102120001_example_a2.sql" },
  ]);
});

test("all of a pull request's migrations move together, keeping their order, across a day's end", () => {
  const main = ["20301231235959_example_a.sql"];
  assert.deepEqual(migrationRenames(["20310101000500_example_d.sql", "20301231230000_example_c.sql"], main), [
    { from: "20301231230000_example_c.sql", to: "20310101000000_example_c.sql" },
    { from: "20310101000500_example_d.sql", to: "20310101000001_example_d.sql" },
  ]);
});

test("files that are not migrations are never renamed", () => {
  assert.deepEqual(migrationRenames(["README.md", "20300101_example.sql", "../20300101000000_x.sql"], MAIN), []);
});

test("the marker names the head commit", () => {
  assert.equal(migrationOrderMarker("abc123"), "<!-- migration-order:abc123 -->");
});

test("stuck migrations are the unapplied ones that sort before the last applied", () => {
  const listed = [
    { local: "20300101090000", remote: "20300101090000" },
    { local: "20300102100000", remote: "" },
    { local: "20300102110000", remote: null },
    { local: "20300102120000", remote: "20300102120000" },
    { local: "20300103000000", remote: "" },
  ];
  assert.deepEqual(stuckMigrations(listed), ["20300102100000", "20300102110000"]);
  assert.deepEqual(stuckMigrations([{ local: "20300101090000", remote: "" }]), []);
  assert.deepEqual(stuckMigrations([]), []);
});

test("a release that stops names the files and says how to go on", () => {
  const text = stuckMessage(["20300102100000"], ["20300102100000_example_c.sql", "20300101090000_example_a.sql"]);
  assert.match(text, /20300102100000_example_c\.sql/);
  assert.doesNotMatch(text, /example_a/);
  assert.match(text, /"Include older migrations"/);
  assert.match(text, /redefines/);
});

test("a manual Release can include older migrations; a push to main never does", () => {
  const release = read(".github/workflows/release.yml");
  assert.match(release, /^ {6}include_older:\n(?: {8}.*\n)*? {8}type: boolean\n {8}default: false$/m);
  assert.match(
    release,
    /^ {6}- name: Apply older migrations too\n {8}if: inputs\.include_older\n {8}run: npx supabase db push --remote --yes --include-all$/m,
  );
  assert.equal(release.match(/--include-all/g)?.length, 1);
  assert.match(
    release,
    /^ {8}if: failure\(\) && steps\.apply\.outcome == 'failure'\n {8}run: node --experimental-strip-types --no-warnings scripts\/release-stuck\.mjs$/m,
  );
});

test("an open pull request whose migration now sorts too early is handed to Claude with its new name", () => {
  const dir = mkdtempSync(join(tmpdir(), "migration-order-"));
  try {
    const head = "2222222222222222222222222222222222222222";
    const prs = [
      {
        number: 8,
        headRefName: "claude/example",
        headRefOid: head,
        isCrossRepository: false,
        mergeable: "MERGEABLE",
        labels: [],
        comments: [],
      },
      {
        number: 9,
        headRefName: "feature/example",
        headRefOid: head,
        isCrossRepository: false,
        mergeable: "MERGEABLE",
        labels: [],
        comments: [],
      },
    ];
    writeFileSync(join(dir, "prs.json"), JSON.stringify(prs));
    const gh = `#!/bin/sh\nif [ "$1 $2" = "pr list" ]; then cat "${dir}/prs.json"; exit 0; fi\nexit 1\n`;
    // main has b; each pull request adds an older one.
    const git =
      `#!/bin/sh\n` +
      `if [ "$1" = "ls-tree" ]; then printf 'supabase/migrations/20300101090000_example_a.sql\\nsupabase/migrations/20300102120000_example_b.sql\\n'; fi\n` +
      `if [ "$1" = "diff" ]; then printf 'supabase/migrations/20300102110000_example_c.sql\\n'; fi\n` +
      `exit 0\n`;
    for (const [name, body] of [
      ["gh", gh],
      ["git", git],
    ]) {
      writeFileSync(join(dir, name), body);
      chmodSync(join(dir, name), 0o755);
    }
    const output = join(dir, "output");
    writeFileSync(output, "");
    const r = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", "scripts/pr-conflicts.mjs", "--dry-run"],
      {
        cwd: new URL(root).pathname,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          GITHUB_REPOSITORY: "example/repo",
          GITHUB_OUTPUT: output,
        },
      },
    );
    assert.equal(r.status, 0, r.stderr);
    // Only the owner's claude/ branch goes to Claude; the other is told what to rename.
    assert.equal(
      readFileSync(output, "utf8"),
      'fix=[{"pr":8,"branch":"claude/example","renames":"20300102110000_example_c.sql -> 20300102120001_example_c.sql"}]\n',
    );
    assert.match(r.stdout, /\[dry run\] comment on #8:\n<!-- migration-order:2{40} -->\n<!-- migration-order-fix -->/);
    assert.match(r.stdout, /\[dry run\] comment on #9:\n<!-- migration-order:2{40} -->\n\*\*A migration/);
    assert.match(r.stdout, /`20300102110000_example_c\.sql` to `20300102120001_example_c\.sql`/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
