import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// A scheduled Compass run has no browser session and no connector token. It proves
// itself with the Compass job key in the x-compass-job header, which every Supabase
// client made inside runAsCompassJob sends. The database lets the key read as the
// owner only in a read-only transaction, and store Compass's own cards
// (supabase/migrations/20261208173000_compass_runs.sql).

const storage = new AsyncLocalStorage<string>();

export function runAsCompassJob<T>(key: string, fn: () => Promise<T>): Promise<T> {
  return storage.run(key, fn);
}

/** The header a Supabase client sends inside a Compass run, else none. */
export function jobHeaders(): Record<string, string> {
  const key = storage.getStore();
  return key ? { "x-compass-job": key } : {};
}
