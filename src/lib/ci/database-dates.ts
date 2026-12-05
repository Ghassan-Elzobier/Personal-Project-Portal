// Spotting a new migration that works out "today" from the database's own date
// (scripts/guard.mjs). The database runs in UTC and cannot see the portal's clock
// (src/lib/dates/clock.ts) or the day the test suite pins, so a date written in SQL
// lands a day early near midnight and no test can check it. Money's month broke
// this way (#287), and two study writes did too (#311). A function takes the day
// from its caller instead; `coalesce(p_today, current_date)` stays allowed as the
// fallback for the code still deployed while a migration ships.

/** The database's own date: current_date, or now() or current_timestamp cast to a date. */
const DATABASE_DATE = /\bcurrent_date\b|\b(?:now\s*\(\s*\)|current_timestamp)\s*::\s*date\b/i;

/** The allowed fallback: a parameter first, the database's date only when it is null. */
const FALLBACK = /\bcoalesce\s*\(\s*p_\w+\s*,\s*current_date\s*\)/gi;

/** The lines of a migration that use the database's date for "today", as `line N: text`. Comments don't count. */
export function databaseDates(sql: string): string[] {
  const found: string[] = [];
  sql.split("\n").forEach((line, i) => {
    const code = line.replace(/--.*$/, "").replace(FALLBACK, "");
    if (DATABASE_DATE.test(code)) found.push(`line ${i + 1}: ${line.trim()}`);
  });
  return found;
}

/**
 * Those lines in the migrations a branch adds (status A in `git diff --name-status`),
 * as `path line N: text`. Migrations already on main are never checked: they are
 * applied, cannot change, and the later clean-ups listed in #311 cover them.
 */
export function newMigrationDates(changes: { status: string; to: string }[], read: (path: string) => string): string[] {
  return changes
    .filter((c) => c.status === "A" && /^supabase\/migrations\/.+\.sql$/.test(c.to))
    .flatMap((c) => databaseDates(read(c.to)).map((l) => `${c.to} ${l}`));
}
