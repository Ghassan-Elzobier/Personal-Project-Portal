import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createClient } from "@supabase/supabase-js";
import { openThenRun, type JobRefusal } from "./job-window";

// A scheduled Compass run has no browser session and no connector token. It proves
// itself with the Compass job key in the x-compass-job header, which every Supabase
// client made inside runAsCompassJob sends. Each run first opens its window
// (compass_job_open): the database lets the key read as the owner only for 5 minutes
// after, only in a read-only transaction, and store Compass's own cards
// (supabase/migrations/20261208173000_compass_runs.sql, 20261209100000_compass_job_windows.sql).

const storage = new AsyncLocalStorage<string>();

/** Opens the run's window with the key, then runs `fn` as the job; a refused open answers `refused(why)`. */
export function runAsCompassJob<T>(key: string, fn: () => Promise<T>, refused: (why: JobRefusal) => T): Promise<T> {
  return storage.run(key, () => openThenRun(() => openWindow(key), fn, refused));
}

function openWindow(key: string) {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "x-compass-job": key } },
  }).rpc("compass_job_open");
}

/** The header a Supabase client sends inside a Compass run, else none. */
export function jobHeaders(): Record<string, string> {
  const key = storage.getStore();
  return key ? { "x-compass-job": key } : {};
}
