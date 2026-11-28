// Migrations that merge out of order. Supabase applies migrations in name order
// and refuses one that sorts before a migration already live ("Found local
// migration files to be inserted before the last migration on remote database").
// Two pull requests built side by side can each pass the guard and still land
// that way: the one that merges second was checked against the main of its time.
//
// Prevention: when main gains a migration, an open pull request whose new one now
// sorts at or before it gets fresh names (scripts/pr-conflicts.mjs). Repair: a
// release that stops names the stuck ones (scripts/release-stuck.mjs).
// Pure, so it is tested; the I/O is in the scripts.

/** A migration file name: a 14-digit UTC timestamp, then words. */
const MIGRATION = /^(\d{14})_([a-z0-9_]+)\.sql$/;

export type Rename = { from: string; to: string };

function parse(stamp: string): number {
  const [y, mo, d, h, mi, s] = [0, 4, 6, 8, 10, 12].map((i, n) => Number(stamp.slice(i, i + (n === 0 ? 4 : 2))));
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

function format(ms: number): string {
  return new Date(ms).toISOString().replace(/\D/g, "").slice(0, 14);
}

/**
 * The renames that put a pull request's new migrations after main's newest.
 * When any of them sorts at or before it, all of them move, in their own order,
 * to one second after main's newest, a second apart. It depends on main alone, so
 * the run that comments and the run that renames agree on the names.
 * Names that are not migrations are left alone.
 */
export function migrationRenames(added: string[], onMain: string[]): Rename[] {
  const mine = added.filter((n) => MIGRATION.test(n)).sort();
  const newest = onMain
    .filter((n) => MIGRATION.test(n))
    .sort()
    .at(-1);
  if (!newest || !mine.some((n) => n <= newest)) return [];
  const start = parse(newest.slice(0, 14)) + 1000;
  return mine.map((from, i) => ({ from, to: `${format(start + i * 1000)}${from.slice(14)}` }));
}

/** In the comment the update leaves, so a pull request hears about it once per head commit. */
export const migrationOrderMarker = (headSha: string) => `<!-- migration-order:${headSha} -->`;

/** One row of `supabase migration list --output-format json`: the version here, and on the database. */
export type ListedMigration = { local?: string | null; remote?: string | null };

/** Migrations here but not applied that sort before the last one applied: `db push` refuses them. */
export function stuckMigrations(listed: ListedMigration[]): string[] {
  const applied = listed.map((m) => m.remote).filter((v): v is string => !!v);
  const last = applied.sort().at(-1);
  if (!last) return [];
  return listed
    .filter((m) => m.local && !m.remote && m.local < last)
    .map((m) => m.local!)
    .sort();
}

/** What a release that stopped on them says, for the run's error and summary. */
export function stuckMessage(stuck: string[], files: string[]): string {
  const names = stuck.map((v) => files.find((f) => f.startsWith(`${v}_`)) ?? v);
  return (
    `These migrations sort before one already applied in production, so the release stopped: ${names.join(", ")}. ` +
    "Check that none of them redefines a table, column or function that a later, applied migration also changes, " +
    'then run Release by hand (Actions, Release, Run workflow) with "Include older migrations" ticked, once. ' +
    'See docs/FACTORY.md, "When a release stops on an older migration".'
  );
}
