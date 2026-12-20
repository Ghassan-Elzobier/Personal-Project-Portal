// Whether the scheduled Compass runs are still getting in, as the error triage sees it.
// A run turned away (a key that no longer matches CRON_SECRET, the daily cap), a
// refused secret, crons switched off or a run Vercel never delivered leave no error,
// and the cards on Today just stop, which looks like Compass having nothing to say.
// So the triage watches the symptom instead: every run that gets in opens a window
// (portal.compass_job_windows), and none has opened for COMPASS_QUIET_HOURS while
// Compass is set up. It keeps one issue for that, found by its marker, and closes it
// once a run gets in again. Pure, so it is tested here; the query and gh calls are in
// scripts/error-triage.mjs, beside the bank sync check (./sync-health.ts).
//
// The repository is public: the issue carries hours only, never a card's text or a key.

/** One row of COMPASS_HEALTH_QUERY. */
export type CompassHealth = {
  /** A Compass job key is registered, so runs are expected. */
  registered: boolean;
  /** When it was registered, which counts as the start before the first window. */
  registered_at: string | null;
  /** When a run last got in: the newest window opened. */
  last_window: string | null;
};

/**
 * How long without a run getting in before it counts as stopped. The runs (vercel.json)
 * go hourly from 06:30 to 20:30 UTC, then reflect at 21:15 and collect at 05:15, so the
 * longest normal gap is under 10 hours overnight. Change this with that schedule.
 */
export const COMPASS_QUIET_HOURS = 12;

/**
 * Whether Compass is set up, and its newest window. A fixed string: the triage runs it
 * as postgres on production, and reads nothing else from these tables.
 */
export const COMPASS_HEALTH_QUERY = `
select
  exists (select 1 from portal.job_keys where scope = 'compass') as registered,
  (select min(created_at) from portal.job_keys where scope = 'compass') as registered_at,
  (select max(opened_at) from portal.compass_job_windows) as last_window
`;

export const COMPASS_MARKER = "<!-- compass-health -->";
export const COMPASS_TITLE = "Compass has stopped running";

/** The query's row, read strictly: anything unexpected becomes a safe default. */
export function compassHealthFrom(row: Record<string, unknown> | undefined): CompassHealth {
  const time = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);
  return {
    registered: row?.registered === true,
    registered_at: time(row?.registered_at),
    last_window: time(row?.last_window),
  };
}

/** Whole hours since the newest window, or since registration before any; null when neither is known. */
export function compassQuietHours(h: CompassHealth, now: Date): number | null {
  const from = h.last_window ?? h.registered_at;
  if (!from) return null;
  return Math.max(0, Math.floor((now.getTime() - Date.parse(from)) / 3_600_000));
}

export type CompassAction = "file" | "update" | "close" | "none";

/** File the issue when the runs have stopped, keep it current while they stay stopped, close it once one gets in. */
export function decideCompass(h: CompassHealth, now: Date, issueOpen: boolean): CompassAction {
  const from = Date.parse(h.last_window ?? h.registered_at ?? "");
  const stopped = h.registered && Number.isFinite(from) && now.getTime() - from > COMPASS_QUIET_HOURS * 3_600_000;
  if (stopped) return issueOpen ? "update" : "file";
  return issueOpen ? "close" : "none";
}

export function compassIssueBody(h: CompassHealth, now: Date): string {
  const quiet = compassQuietHours(h, now);
  const since = quiet === null ? "unknown" : `${quiet} hours`;
  return [
    COMPASS_MARKER,
    `**Filed automatically by the error triage.** Compass is set up, but no scheduled run has got in for ` +
      `more than ${COMPASS_QUIET_HOURS} hours, so no new cards reach Today or the phone. ` +
      `This closes itself once a run gets in again.`,
    "",
    "| | |",
    "| --- | --- |",
    `| No run has got in for | ${since}${h.last_window ? "" : " (none since registering)"} |`,
    "",
    "If `CRON_SECRET` changed, or a rollback brought back an older one, the runs' key no longer matches: " +
      "open /compass and tap Register. Otherwise check that Vercel's crons are on and that `CRON_SECRET` " +
      "is set in Vercel (a refused secret stops a run before it opens its window).",
  ].join("\n");
}

export function compassClosedComment(h: CompassHealth): string {
  return h.registered ? "A scheduled Compass run got in again." : "Compass is not set up any more.";
}
