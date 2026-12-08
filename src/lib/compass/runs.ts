// When a scheduled Compass run acts, and what it sends and reads. Pure, so it is tested.
//
// Vercel Cron's times are UTC and the owner's are not, so vercel.json calls the run
// every hour through the day (RUN_HOURS_UTC). A call acts:
// - at a fixed time, when the owner's local hour is one of SLOTS (about 07:30, 12:30
//   and 19:30 local all year, whether the clocks are on summer time or not);
// - between them, only when an event is waiting (a gym session finished, a study
//   session logged, a bill alert): so Compass catches up soon after;
// - otherwise not at all.
// collectCards still applies quiet hours, the budget, cooldowns and de-duplication.

import { createHmac } from "node:crypto";
import { dateIn } from "../dates/week.ts";
import type { CandidateCard, KnownCard } from "./types.ts";

/** The owner's local hours a run always acts in, with what each is called. */
export const SLOTS = { 7: "morning", 12: "midday", 19: "evening" } as const;
export type Slot = (typeof SLOTS)[keyof typeof SLOTS];

/** The UTC hours vercel.json calls the run, at minute 30: every local slot hour falls in one, at UTC+0 or UTC+1. */
export const RUN_HOURS_UTC = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const;

/** The fixed slot a local time falls in (minutes after midnight), or null between them. */
export function slotAt(minutes: number): Slot | null {
  const hour = Math.floor(minutes / 60) as keyof typeof SLOTS;
  return SLOTS[hour] ?? null;
}

export type RunEvent = { id: number; kind: string; subject: string };

/** Why this call runs, or null when it has nothing to do. */
export function runReason(minutes: number, events: readonly RunEvent[]): Slot | "events" | null {
  return slotAt(minutes) ?? (events.length > 0 ? "events" : null);
}

/**
 * The Compass job key: worked out from CRON_SECRET, so there is no new secret to
 * keep, yet it is not CRON_SECRET itself. The database holds only its sha256.
 */
export function compassJobKey(cronSecret: string): string {
  return createHmac("sha256", cronSecret).update("compass-job").digest("hex");
}

type RawRead = {
  known?: { signal_id: string; dedupe: string; created_at: string; open: boolean }[];
  events?: RunEvent[];
};

/** compass_run_read's answer: the known cards, each dated in the owner's time zone, and the waiting events. */
export function parseRunRead(raw: unknown, timeZone: string): { known: KnownCard[]; events: RunEvent[] } {
  const r = (raw ?? {}) as RawRead;
  return {
    known: (r.known ?? []).map((k) => ({
      signalId: k.signal_id,
      dedupe: k.dedupe,
      createdOn: dateIn(new Date(k.created_at), timeZone),
      open: k.open,
    })),
    events: (r.events ?? []).map((e) => ({ id: Number(e.id), kind: e.kind, subject: e.subject })),
  };
}

/** Cards as compass_store_cards takes them: the columns of portal.compass_cards. */
export function cardRows(cards: readonly CandidateCard[]) {
  return cards.map((c) => ({
    signal_id: c.signalId,
    kind: c.kind,
    space: c.space,
    text: c.text,
    why: c.why,
    confidence: c.confidence,
    evidence_ids: c.evidenceIds,
    action_op: c.actionOp,
    action_args: c.actionArgs,
    expires_at: c.expiresAt,
    dedupe: c.dedupe,
  }));
}
