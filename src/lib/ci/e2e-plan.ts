// What scripts/e2e.sh asks Playwright to run. The `state` project depends on every
// other project (playwright.config.ts), so naming one save test would run the whole
// suite first. When every file named is a save test, the plan is two runs instead:
// sign in (the setup project), then just those files in the state project, without
// its dependencies. Anything else, including no files at all as in CI, runs as given.

/** The save tests: the same pattern as `STATE` in playwright.config.ts (a unit test holds them equal). */
export const STATE_SPEC = /[\\/]state-[a-z0-9-]+\.spec\.ts$/;

/** Playwright flags whose value may come as the next argument rather than after `=`. */
const TAKES_VALUE = new Set([
  "-c",
  "--config",
  "-g",
  "--grep",
  "--grep-invert",
  "-j",
  "--workers",
  "--max-failures",
  "--output",
  "--project",
  "--repeat-each",
  "--reporter",
  "--retries",
  "--shard",
  "--timeout",
  "--trace",
]);

/** The file arguments, or null when the arguments already pick projects themselves. */
const files = (args: readonly string[]) => {
  const found: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--project" || arg.startsWith("--project=")) return null;
    if (TAKES_VALUE.has(arg)) i++;
    else if (!arg.startsWith("-")) found.push(arg);
  }
  return found;
};

/** The Playwright runs for these arguments, in order: one run of them as given, or sign-in then the save tests. */
export const e2ePlan = (args: readonly string[]): string[][] => {
  const named = files(args);
  if (!named || named.length === 0 || !named.every((file) => STATE_SPEC.test(file))) return [[...args]];
  return [["--project=setup"], ["--project=state", "--no-deps", ...args]];
};

/** The plan as scripts/e2e.sh reads it: each run's argument count, then its arguments, all ended by NUL. */
export const encodePlan = (runs: readonly (readonly string[])[]) =>
  runs.map((run) => [String(run.length), ...run].map((part) => `${part}\0`).join("")).join("");
