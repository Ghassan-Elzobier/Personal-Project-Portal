import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decryptToken, encryptToken } from "../calendar/token-crypto.ts";
import {
  PUSH_OPENS,
  PUSH_PER_DAY,
  PUSH_TEXT,
  choosePushes,
  parsePushRead,
  parseSubscription,
  pushKind,
  pushPayload,
  pushSealKey,
  subscriptionGone,
  vapidSubject,
} from "./push.ts";
import { harsh } from "./wording.ts";

// Made-up cards: only the fields the push choice reads.
const bill = (n: number) => ({ signalId: "money-look", evidenceIds: [`bill:${n}`], dedupe: `money-look:bill:${n}` });
const payday = { signalId: "money-look", evidenceIds: ["payday:2026-12-08"], dedupe: "money-look:payday:2026-12-08" };
const food = (n: number) => ({ signalId: "food-use-today", evidenceIds: [`b${n}`], dedupe: `food-use-today:b${n}` });
const cross = { signalId: "compass-cross", evidenceIds: ["bill:1"], dedupe: "compass-cross:1" };
const idea = { signalId: "compass-idea", evidenceIds: [], dedupe: "compass-idea:2026-12-07" };
const NOON = 12 * 60;

test("only a bill going out and food best eaten today push; payday, cross cards and the idea never do", () => {
  assert.equal(pushKind(bill(1)), "bill");
  assert.equal(pushKind(food(1)), "food");
  assert.equal(pushKind(payday), null);
  assert.equal(pushKind(cross), null);
  assert.equal(pushKind(idea), null);
  assert.equal(pushKind({ signalId: "recall-due", evidenceIds: ["bill:1"] }), null);
});

test("new urgent cards push, in the run's order", () => {
  assert.deepEqual(
    choosePushes({ cards: [payday, bill(1), cross, food(1)], known: [], sent: [], sentToday: 0, now: NOON }),
    [
      { dedupe: "money-look:bill:1", kind: "bill" },
      { dedupe: "food-use-today:b1", kind: "food" },
    ],
  );
});

test("at most two a day: the day's pushes so far take room", () => {
  const cards = [bill(1), food(1), food(2)];
  assert.equal(PUSH_PER_DAY, 2);
  assert.equal(choosePushes({ cards, known: [], sent: [], sentToday: 0, now: NOON }).length, 2);
  assert.deepEqual(choosePushes({ cards, known: [], sent: [], sentToday: 1, now: NOON }), [
    { dedupe: "money-look:bill:1", kind: "bill" },
  ]);
  assert.deepEqual(choosePushes({ cards, known: [], sent: [], sentToday: 2, now: NOON }), []);
  assert.deepEqual(choosePushes({ cards, known: [], sent: [], sentToday: 5, now: NOON }), []);
});

test("none in quiet hours", () => {
  const cards = [bill(1)];
  assert.deepEqual(choosePushes({ cards, known: [], sent: [], sentToday: 0, now: 21 * 60 }), []);
  assert.deepEqual(choosePushes({ cards, known: [], sent: [], sentToday: 0, now: 6 * 60 + 59 }), []);
  assert.equal(choosePushes({ cards, known: [], sent: [], sentToday: 0, now: 7 * 60 }).length, 1);
  assert.deepEqual(
    choosePushes({ cards, known: [], sent: [], sentToday: 0, now: NOON, quiet: { from: 11 * 60, until: 13 * 60 } }),
    [],
  );
});

test("never a repeat: a card known before the run, already pushed, or twice in one run", () => {
  const cards = [bill(1), bill(1), food(1), food(2)];
  assert.deepEqual(
    choosePushes({
      cards,
      known: [{ dedupe: "food-use-today:b1" }],
      sent: ["money-look:bill:1"],
      sentToday: 0,
      now: NOON,
    }),
    [{ dedupe: "food-use-today:b2", kind: "food" }],
  );
  assert.deepEqual(choosePushes({ cards: [bill(3), bill(3)], known: [], sent: [], sentToday: 0, now: NOON }), [
    { dedupe: "money-look:bill:3", kind: "bill" },
  ]);
});

test("the words are fixed per kind, gentle, and carry no number, name or link", () => {
  for (const kind of ["bill", "food"] as const) {
    const { title, body } = PUSH_TEXT[kind];
    assert.equal(harsh(body), false, body);
    assert.doesNotMatch(`${title} ${body}`, /\d|£|\$|https?:|!|soon as|urgent|now\b|hurry|don't forget/i);
    assert.deepEqual(JSON.parse(pushPayload(kind)), { title, body });
  }
  assert.equal(PUSH_TEXT.bill.body, "A bill goes out soon. Have a look when it suits you.");
  assert.equal(PUSH_OPENS, "/compass");
});

test("the service worker opens /compass and shows only the payload's title and body", () => {
  const sw = readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8");
  assert.ok(sw.includes(`"${PUSH_OPENS}"`));
  assert.doesNotMatch(sw, /openWindow\((?!OPENS)/);
  assert.doesNotMatch(sw, /data\.(url|href|link)/);
});

test("a subscription the push service says is gone is dropped; other failures are not", () => {
  assert.equal(subscriptionGone(404), true);
  assert.equal(subscriptionGone(410), true);
  assert.equal(subscriptionGone(429), false);
  assert.equal(subscriptionGone(500), false);
  assert.equal(subscriptionGone(undefined), false);
});

const SUB = {
  endpoint: "https://push.example.test/send/made-up",
  keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) },
};

test("a browser subscription is kept to an https endpoint and its two keys", () => {
  assert.deepEqual(parseSubscription(SUB), { endpoint: SUB.endpoint, p256dh: SUB.keys.p256dh, auth: SUB.keys.auth });
  assert.equal(parseSubscription({ ...SUB, endpoint: "http://push.example.test/x" }), null);
  assert.equal(parseSubscription({ ...SUB, endpoint: "javascript:alert(1)" }), null);
  assert.equal(parseSubscription({ ...SUB, keys: { p256dh: "short", auth: SUB.keys.auth } }), null);
  assert.equal(parseSubscription({ ...SUB, keys: { p256dh: SUB.keys.p256dh, auth: "has spaces in it" } }), null);
  assert.equal(parseSubscription(null), null);
  assert.equal(parseSubscription("nope"), null);
});

test("the read keeps its shape and drops anything that is not a subscription", () => {
  const read = parsePushRead({
    public_key: "K".repeat(87),
    sealed_private: "v1.a.b.c",
    subscriptions: [{ endpoint: SUB.endpoint, ...SUB.keys }, { endpoint: "http://x" }],
    sent_today: 1,
    sent: ["money-look:bill:1", 3],
  });
  assert.equal(read.subscriptions.length, 1);
  assert.equal(read.sentToday, 1);
  assert.deepEqual(read.sent, ["money-look:bill:1"]);
  assert.deepEqual(parsePushRead(null), {
    publicKey: null,
    sealedPrivate: null,
    subscriptions: [],
    sentToday: 0,
    sent: [],
  });
});

test("the private key seals under a key worked out from CRON_SECRET, and only that secret opens it", () => {
  const key = pushSealKey("made-up-cron-secret");
  assert.equal(Buffer.from(key, "base64").length, 32);
  const sealed = encryptToken("made-up-private-key", key);
  assert.equal(decryptToken(sealed, pushSealKey("made-up-cron-secret")), "made-up-private-key");
  assert.throws(() => decryptToken(sealed, pushSealKey("another-secret")));
  assert.notEqual(pushSealKey("made-up-cron-secret"), Buffer.from("made-up-cron-secret").toString("base64"));
});

test("VAPID's contact is the portal's https address when there is one", () => {
  assert.equal(vapidSubject("https://portal.example.test/", undefined), "https://portal.example.test");
  assert.equal(vapidSubject("http://localhost:3100", "portal.example.test"), "https://portal.example.test");
  assert.equal(vapidSubject(undefined, undefined), "mailto:compass@example.test");
});
