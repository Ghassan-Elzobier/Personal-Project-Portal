// Which of a run's cards reach the owner's phone as a push, and what the push says.
// Pure, so it is tested; the sending is push-send.ts.
//
// Only urgent kinds push, decided here and never by the model: Money's prompt about a
// bill going out (money-look whose prompt key is `bill:…`) and food best eaten today
// (food-use-today). The composer's cross cards and the weekly idea never push. A card
// pushes once, only when it is new this run, at most PUSH_PER_DAY a day (the owner's
// day) and never in quiet hours. The words are fixed per kind: no amounts, names or
// other data on the lock screen, and a tap opens /compass, never a link from data.
// Every card is in the inbox too, so a push that never comes costs nothing.

import { createHmac } from "node:crypto";
import { QUIET, inQuietHours } from "./collect.ts";
import type { CandidateCard, KnownCard } from "./types.ts";

export const PUSH_PER_DAY = 2;
/** Where every push opens: fixed, never taken from a card. */
export const PUSH_OPENS = "/compass";

export type PushKind = "bill" | "food";

export const PUSH_TEXT: Record<PushKind, { title: string; body: string }> = {
  bill: { title: "Compass", body: "A bill goes out soon. Have a look when it suits you." },
  food: { title: "Compass", body: "Some food is best eaten today. Have a look when it suits you." },
};

/** The push kind of a card, or null when it never pushes. */
export function pushKind(card: Pick<CandidateCard, "signalId" | "evidenceIds">): PushKind | null {
  if (card.signalId === "food-use-today") return "food";
  if (card.signalId === "money-look" && card.evidenceIds[0]?.split(":")[0] === "bill") return "bill";
  return null;
}

export type PushChoice = { dedupe: string; kind: PushKind };

/**
 * The run's cards to push: urgent, new this run (not known before it, never pushed),
 * one a card, outside quiet hours, and no more than the day has room for.
 */
export function choosePushes(input: {
  cards: readonly Pick<CandidateCard, "signalId" | "evidenceIds" | "dedupe">[];
  known: readonly Pick<KnownCard, "dedupe">[];
  sent: readonly string[];
  sentToday: number;
  /** Minutes after midnight now, in the owner's time zone. */
  now: number;
  quiet?: { from: number; until: number };
}): PushChoice[] {
  if (inQuietHours(input.now, input.quiet ?? QUIET)) return [];
  const room = Math.max(0, PUSH_PER_DAY - input.sentToday);
  if (room === 0) return [];
  const seen = new Set([...input.known.map((k) => k.dedupe), ...input.sent]);
  const out: PushChoice[] = [];
  for (const card of input.cards) {
    const kind = pushKind(card);
    if (!kind || seen.has(card.dedupe)) continue;
    seen.add(card.dedupe);
    out.push({ dedupe: card.dedupe, kind });
  }
  return out.slice(0, room);
}

/** What the service worker (public/sw.js) shows: fixed words for the kind, nothing else. */
export function pushPayload(kind: PushKind): string {
  return JSON.stringify(PUSH_TEXT[kind]);
}

/** Whether the push service says the subscription is gone for good, so it is dropped. */
export const subscriptionGone = (status: number | undefined) => status === 404 || status === 410;

export type PushSubscriptionRow = { endpoint: string; p256dh: string; auth: string };

export type PushState = {
  publicKey: string | null;
  sealedPrivate: string | null;
  subscriptions: PushSubscriptionRow[];
  sentToday: number;
  sent: string[];
};

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** compass_push_read's answer, kept to its shape. */
export function parsePushRead(raw: unknown): PushState {
  const r = (raw ?? {}) as Record<string, unknown>;
  const subs = Array.isArray(r.subscriptions) ? r.subscriptions : [];
  return {
    publicKey: str(r.public_key),
    sealedPrivate: str(r.sealed_private),
    subscriptions: subs.map(parseSubscription).filter((s): s is PushSubscriptionRow => s !== null),
    sentToday: typeof r.sent_today === "number" && r.sent_today >= 0 ? r.sent_today : 0,
    sent: Array.isArray(r.sent) ? r.sent.filter((d): d is string => typeof d === "string") : [],
  };
}

const B64URL = /^[A-Za-z0-9_=-]+$/;

/**
 * A subscription as the browser gives it (`PushSubscription.toJSON()`) or the
 * database keeps it, or null when it is not one: an https endpoint and the two keys.
 */
export function parseSubscription(raw: unknown): PushSubscriptionRow | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const keys = (typeof r.keys === "object" && r.keys !== null ? r.keys : r) as Record<string, unknown>;
  const endpoint = str(r.endpoint);
  const p256dh = str(keys.p256dh);
  const auth = str(keys.auth);
  if (!endpoint || !p256dh || !auth) return null;
  if (endpoint.length > 1000 || !/^https:\/\/\S+$/.test(endpoint)) return null;
  try {
    if (new URL(endpoint).protocol !== "https:") return null;
  } catch {
    return null;
  }
  if (!B64URL.test(p256dh) || p256dh.length < 40 || p256dh.length > 200) return null;
  if (!B64URL.test(auth) || auth.length < 8 || auth.length > 64) return null;
  return { endpoint, p256dh, auth };
}

/**
 * The key the VAPID private key is sealed with (src/lib/calendar/token-crypto.ts takes
 * it base64): worked out from CRON_SECRET, so there is no new secret to keep, and a
 * copy of the database holds no usable key.
 */
export function pushSealKey(cronSecret: string): string {
  return createHmac("sha256", cronSecret).update("compass-push-vapid").digest("base64");
}

/** VAPID's contact: the portal's https address, else a made-up mailbox push services accept. */
export function vapidSubject(siteUrl: string | undefined, vercelHost: string | undefined): string {
  const site = siteUrl?.trim().replace(/\/$/, "");
  if (site?.startsWith("https://")) return site;
  if (vercelHost?.trim()) return `https://${vercelHost.trim()}`;
  return "mailto:compass@example.test";
}
