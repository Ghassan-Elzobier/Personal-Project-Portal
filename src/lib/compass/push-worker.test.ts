import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { contentSecurityPolicy } from "../auth/csp.ts";

// Compass's service worker: the browser fetches /sw.js on its own, with no page to
// sign in from, so it must never be sent to /login, and the pages' policy must let
// it register.

const session = readFileSync(new URL("../supabase/session.ts", import.meta.url), "utf8");

test("the service worker is a public file", () => {
  assert.ok(existsSync(new URL("../../../public/sw.js", import.meta.url)));
});

test("the service worker skips the sign-in redirect", () => {
  const publicPaths = /const PUBLIC_PATHS = \[([^\]]*)\]/.exec(session)?.[1] ?? "";
  assert.ok(publicPaths.includes(`"/sw.js"`), "/sw.js is in PUBLIC_PATHS");
});

test("the pages' policy lets the portal's own service worker register, and no other", () => {
  const worker = contentSecurityPolicy("abc123", false)
    .split("; ")
    .find((d) => d.startsWith("worker-src "));
  assert.equal(worker, "worker-src 'self'");
});
