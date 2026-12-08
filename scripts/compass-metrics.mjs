#!/usr/bin/env node
// Compass's scrubbed counts: for each signal id over the last four weeks, how many
// cards it showed and what became of them, and the composer's month. Nothing else
// can come back: the key reads public.compass_metrics alone, and parseMetrics keeps
// numbers and signal ids only (src/lib/compass/metrics.ts).
//
// The key is COMPASS_METRICS_KEY, made once on /compass ("Let R&D see Compass's
// counts"). It asks for push's counts too (times turned on, turned off, pushes sent).
// In R&D it is a secret only the brief's script step may read, never a
// step that runs Claude. With no key, it says the counts aren't connected.
//
//   COMPASS_METRICS_KEY=… node --experimental-strip-types --no-warnings scripts/compass-metrics.mjs
//
// Used by scripts/rnd.mjs brief (the `compass` focus) and scripts/factory-metrics.mjs.
// Never commit what it prints: the repository is public, and these are the owner's counts.
import { pathToFileURL } from "node:url";
import {
  METRICS_DAYS,
  NOT_CONNECTED,
  metricsTable,
  parseMetrics,
  parsePushCounts,
  pushLine,
} from "../src/lib/compass/metrics.ts";
import { readMetricsKey } from "../src/lib/compass/metrics-key.ts";

/**
 * { metrics, push } when the counts were read (push null when the database has none),
 * or { problem } saying why not, never with the key in it.
 */
export async function readCompassMetrics(secret = process.env.COMPASS_METRICS_KEY, now = new Date()) {
  if (!secret?.trim()) return { problem: NOT_CONNECTED };
  const key = readMetricsKey(secret);
  if (!key) return { problem: "Compass counts aren't connected: COMPASS_METRICS_KEY is not a key from /compass." };
  try {
    const res = await fetch(`${key.url}/rest/v1/rpc/compass_metrics`, {
      method: "POST",
      headers: { apikey: key.anon, authorization: `Bearer ${key.anon}`, "content-type": "application/json" },
      body: JSON.stringify({
        p_key: key.key,
        p_today: now.toISOString().slice(0, 10),
        p_days: METRICS_DAYS,
        p_push: true,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401 || res.status === 403)
      return { problem: "Compass counts weren't read: the key was refused. Make a new one on /compass." };
    if (!res.ok) return { problem: `Compass counts weren't read: the database answered ${res.status}.` };
    const body = await res.json();
    const metrics = parseMetrics(body);
    return metrics
      ? { metrics, push: parsePushCounts(body) }
      : { problem: "Compass counts weren't read: the answer was not counts." };
  } catch (e) {
    return { problem: `Compass counts weren't read: ${e instanceof Error ? e.name : "an error"}.` };
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const read = await readCompassMetrics();
  console.log(read.metrics ? [...metricsTable(read.metrics), "", pushLine(read.push)].join("\n") : read.problem);
}
