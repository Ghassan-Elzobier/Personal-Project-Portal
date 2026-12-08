import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The nightly reflection's two cron calls: once each, the collection in the morning
// before the first run (06:30 UTC), and both let past the sign-in redirect, since a
// cron call has no browser session.

const config = JSON.parse(readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8")) as {
  crons: { path: string; schedule: string }[];
};
const session = readFileSync(new URL("../supabase/session.ts", import.meta.url), "utf8");

test("vercel.json sends the reflection each evening and collects it each morning before the first run", () => {
  const at = (path: string) => config.crons.filter((c) => c.path === path).map((c) => c.schedule);
  assert.deepEqual(at("/api/compass/reflect"), ["15 21 * * *"]);
  assert.deepEqual(at("/api/compass/collect"), ["15 5 * * *"]);
});

test("every Compass cron route skips the browser-session check", () => {
  for (const path of new Set(config.crons.map((c) => c.path).filter((p) => p.startsWith("/api/compass/"))))
    assert.ok(session.includes(`"${path}"`), `${path} is in CONNECTOR_PATHS`);
});
