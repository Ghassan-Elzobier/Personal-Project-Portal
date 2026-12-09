// The first step of every scheduled Compass run: open its window. The database lets
// the Compass job key read as the owner only within 5 minutes of a window opening, and
// opens at most 24 in a day (supabase/migrations/20261209100000_compass_job_windows.sql).
// Pure, so it is tested: the call to the database is passed in (./job.ts).

/** Why a run's window was not opened: the key is not this deployment's, or too many runs opened today. */
export type JobRefusal = "NOT_REGISTERED" | "TOO_MANY";

type OpenAnswer = { data: unknown; error: { code?: string; message: string } | null };

/**
 * Opens the run's window, then runs `fn`. A refused open runs nothing and answers
 * `refused(why)`, never throwing; any other failure throws, as a failed read would.
 */
export async function openThenRun<T>(
  open: () => PromiseLike<OpenAnswer>,
  fn: () => Promise<T>,
  refused: (why: JobRefusal) => T,
): Promise<T> {
  const { data, error } = await open();
  if (error) {
    if (error.code === "42501") return refused("NOT_REGISTERED");
    throw new Error(`Compass 'compass_job_open' failed: '${error.code ?? "UNKNOWN"}'`);
  }
  if (data !== true) return refused("TOO_MANY");
  return fn();
}
