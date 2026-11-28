#!/usr/bin/env node
// After `supabase db push` failed in Release: if the cause is migrations that
// sort before one already live, name them and say what to do, as the run's error
// and in its summary. Rules in src/lib/ci/migration-order.ts. Needs a linked project.
//
//   node --experimental-strip-types --no-warnings scripts/release-stuck.mjs
import { spawnSync } from "node:child_process";
import { appendFileSync, readdirSync } from "node:fs";
import { stuckMessage, stuckMigrations } from "../src/lib/ci/migration-order.ts";

const r = spawnSync("npx", ["supabase", "migration", "list", "--remote", "--output-format", "json", "--agent", "no"], {
  encoding: "utf8",
});
// The JSON is the last line that starts with a brace; the CLI may print notices around it.
const line = (r.stdout ?? "")
  .split("\n")
  .filter((l) => l.startsWith("{"))
  .at(-1);
let listed = [];
try {
  listed = JSON.parse(line ?? "{}").migrations ?? [];
} catch {
  console.log("Could not read the migration list, so the cause is not known.");
}
const stuck = stuckMigrations(listed);
if (stuck.length === 0) {
  console.log("No migration sorts before one already applied: the failure has another cause, in the step above.");
} else {
  const message = stuckMessage(stuck, readdirSync("supabase/migrations"));
  console.log(`::error title=Migrations out of order::${message}`);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Release stopped\n\n${message}\n`);
}
