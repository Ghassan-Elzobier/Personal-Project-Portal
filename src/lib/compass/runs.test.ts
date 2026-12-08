import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addDays, zonedParts } from "../dates/week.ts";
import { cardRows, compassJobKey, parseRunRead, RUN_HOURS_UTC, runReason, slotAt } from "./runs.ts";
import type { CandidateCard } from "./types.ts";

test("a run acts at about 07:30, 12:30 and 19:30 local, and not in between", () => {
  assert.equal(slotAt(7 * 60 + 30), "morning");
  assert.equal(slotAt(12 * 60 + 30), "midday");
  assert.equal(slotAt(19 * 60 + 30), "evening");
  assert.equal(slotAt(8 * 60 + 30), null);
  assert.equal(slotAt(6 * 60 + 59), null);
});

test("between the fixed times a run acts only when an event is waiting", () => {
  const event = { id: 1, kind: "gym-finished", subject: "gym:2026-11-16" };
  assert.equal(runReason(15 * 60, []), null);
  assert.equal(runReason(15 * 60, [event]), "events");
  assert.equal(runReason(12 * 60 + 30, [event]), "midday");
});

test("vercel.json calls the run at minute 30 of every hour in RUN_HOURS_UTC", () => {
  const config = JSON.parse(readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8")) as {
    crons: { path: string; schedule: string }[];
  };
  const schedules = config.crons.filter((c) => c.path === "/api/compass/run").map((c) => c.schedule);
  assert.deepEqual(
    schedules,
    RUN_HOURS_UTC.map((h) => `30 ${h} * * *`),
  );
});

for (const timeZone of ["Europe/London", "UTC"]) {
  test(`in ${timeZone}, every day of the year has each fixed time exactly once`, () => {
    for (let day = "2026-01-01"; day < "2027-01-01"; day = addDays(day, 1)) {
      const slots = RUN_HOURS_UTC.map((h) =>
        slotAt(zonedParts(new Date(`${day}T${String(h).padStart(2, "0")}:30:00Z`), timeZone).minutes),
      ).filter(Boolean);
      assert.deepEqual(slots, ["morning", "midday", "evening"], day);
    }
  });
}

test("the job key comes from CRON_SECRET, stays the same, and is not the secret", () => {
  const key = compassJobKey("made-up-cron-secret");
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(compassJobKey("made-up-cron-secret"), key);
  assert.notEqual(compassJobKey("another-made-up-secret"), key);
  assert.ok(!key.includes("made-up"));
});

test("known cards are dated in the owner's time zone", () => {
  const read = parseRunRead(
    {
      known: [{ signal_id: "money-look", dedupe: "money-look:x", created_at: "2026-07-06T23:30:00Z", open: true }],
      events: [{ id: "4", kind: "bill-alert", subject: "alert:9" }],
    },
    "Europe/London",
  );
  assert.deepEqual(read.known, [
    { signalId: "money-look", dedupe: "money-look:x", createdOn: "2026-07-07", open: true },
  ]);
  assert.deepEqual(read.events, [{ id: 4, kind: "bill-alert", subject: "alert:9" }]);
  assert.deepEqual(parseRunRead(null, "UTC"), { known: [], events: [] });
});

test("a card is sent with the table's column names", () => {
  const card: CandidateCard = {
    signalId: "money-look",
    kind: "review",
    space: "life",
    text: "Have a look in Money?",
    why: "Made up.",
    confidence: 0.7,
    evidenceIds: ["bill:1"],
    actionOp: "open",
    actionArgs: { href: "/life/money" },
    expiresAt: "2026-11-17",
    dedupe: "money-look:bill",
  };
  assert.deepEqual(cardRows([card]), [
    {
      signal_id: "money-look",
      kind: "review",
      space: "life",
      text: "Have a look in Money?",
      why: "Made up.",
      confidence: 0.7,
      evidence_ids: ["bill:1"],
      action_op: "open",
      action_args: { href: "/life/money" },
      expires_at: "2026-11-17",
      dedupe: "money-look:bill",
    },
  ]);
});
