import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMPASS_MARKER,
  COMPASS_QUIET_HOURS,
  compassClosedComment,
  compassHealthFrom,
  compassIssueBody,
  decideCompass,
} from "./compass-health.ts";

// Made-up rows, as COMPASS_HEALTH_QUERY returns them.
const now = new Date("2026-12-20T12:00:00Z");
const row = {
  registered: true,
  registered_at: "2026-12-01 09:00:00.123456+00",
  last_window: "2026-12-19 22:59:30.5+00",
};

test("the triage files one issue when a set-up Compass has had no run get in for 13 hours", () => {
  const h = compassHealthFrom(row);
  assert.equal(decideCompass(h, now, false), "file");
  assert.equal(decideCompass(h, now, true), "update", "an open issue is kept current, never filed twice");
});

test("the triage closes the issue once a run has got in again", () => {
  const h = compassHealthFrom({ ...row, last_window: "2026-12-20T10:00:00Z" });
  assert.equal(decideCompass(h, now, true), "close");
  assert.equal(decideCompass(h, now, false), "none");
});

test("the triage does nothing when no Compass job key is registered", () => {
  const h = compassHealthFrom({ registered: false, registered_at: null, last_window: "2026-12-01T09:00:00Z" });
  assert.equal(decideCompass(h, now, false), "none");
  assert.equal(compassClosedComment(h), "Compass is not set up any more.");
});

test("a key that never let a run in counts from when it was registered", () => {
  const old = compassHealthFrom({ registered: true, registered_at: "2026-12-19T23:00:00Z", last_window: null });
  assert.equal(decideCompass(old, now, false), "file", "registered 13 hours ago");
  const fresh = compassHealthFrom({ registered: true, registered_at: "2026-12-20T11:00:00Z", last_window: null });
  assert.equal(decideCompass(fresh, now, false), "none", "registered 1 hour ago");
});

test("the threshold sits above the longest normal overnight gap", () => {
  // The last hourly run is at 20:30 UTC and the next at 06:30 (vercel.json): 10 hours.
  assert.ok(COMPASS_QUIET_HOURS > 10);
  const night = compassHealthFrom({ ...row, last_window: "2026-12-19T20:30:00Z" });
  assert.equal(decideCompass(night, new Date("2026-12-20T06:29:00Z"), false), "none");
});

test("a missing or malformed row is read as not set up", () => {
  for (const bad of [
    undefined,
    {},
    { registered: "true", registered_at: "2026-12-01T09:00:00Z", last_window: null },
    { registered: 1, registered_at: 5, last_window: {} },
  ]) {
    const h = compassHealthFrom(bad as Record<string, unknown> | undefined);
    assert.equal(h.registered, false);
    assert.equal(decideCompass(h, now, false), "none");
  }
  const garbled = compassHealthFrom({ registered: true, registered_at: "soon", last_window: "not a time" });
  assert.equal(garbled.registered_at, null);
  assert.equal(garbled.last_window, null);
  assert.equal(decideCompass(garbled, now, false), "none", "no time to count from is not an alarm");
});

test("the issue carries its marker and the quiet hours, and nothing else from the row", () => {
  const body = compassIssueBody(
    compassHealthFrom({ ...row, card: "Chicken is best used today", key: "k3y-example-0000" }),
    now,
  );
  assert.ok(body.startsWith(COMPASS_MARKER));
  assert.match(body, /No run has got in for \| 13 hours \|/);
  assert.doesNotMatch(body, /Chicken|k3y-example|2026/);
  assert.match(
    compassIssueBody(compassHealthFrom({ ...row, last_window: null }), now),
    /\| 458 hours \(none since registering\) \|/,
  );
});
