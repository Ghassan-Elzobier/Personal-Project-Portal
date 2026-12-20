// collectCards: runs every signal on today's snapshot and keeps the few cards worth
// showing, by rules applied in code, never left to a model:
// - quiet hours: no new cards late in the evening or early in the morning;
// - the budget: at most MAX_CARDS open at once, so a run adds only what fits beside
//   the cards still open;
// - cooldowns: a signal that made a card within its cooldown stays quiet;
// - de-duplication: a card the owner already has (open or answered) is not made again;
// - wording: a card that breaks the table's limits or the tone rules is dropped.
// The most confident cards win; ties keep the signal list's order. Pure, so it is tested.

import { addDays } from "../dates/week.ts";
import { SIGNALS } from "./signals/index.ts";
import type { CandidateCard, KnownCard, Signal, Snapshot } from "./types.ts";
import { cardProblem } from "./wording.ts";

/** At most this many Compass cards open at once. */
export const MAX_CARDS = 3;

/** Quiet hours, in minutes after midnight: from 21:00 until 07:00 no new cards. */
export const QUIET = { from: 21 * 60, until: 7 * 60 };

export function inQuietHours(now: number, quiet = QUIET): boolean {
  return quiet.from > quiet.until ? now >= quiet.from || now < quiet.until : now >= quiet.from && now < quiet.until;
}

/** The dedupe key for a signal's card about `subject`: at most 120 characters, as the table allows. */
export function dedupeKey(signalId: string, subject: string): string {
  return `${signalId}:${subject}`.slice(0, 120);
}

/** Whether a signal made a card within its cooldown, as of `today`. */
function cooling(signal: Signal, known: KnownCard[], today: string): boolean {
  const since = addDays(today, -signal.cooldownDays);
  return known.some((k) => k.signalId === signal.id && k.createdOn > since);
}

/**
 * The open cards whose reason has passed: asked again on the fresh snapshot, ignoring
 * cooldowns, their signal no longer proposes them (nothing, or another subject). Only
 * a signal in `signals` that lists its `reads`, with every one of them read, settles a
 * card, so a failed read never closes one; watches, ideas and the composer's cross
 * cards are never settled. Nothing is done for the owner: Compass only notices.
 */
export function settleable(
  snapshot: Snapshot,
  known: readonly KnownCard[],
  signals: readonly Signal[] = SIGNALS,
): string[] {
  const byId = new Map(signals.map((s) => [s.id, s]));
  const asked = new Map<string, string | null>();
  const settled: string[] = [];
  for (const k of known) {
    const signal = byId.get(k.signalId);
    if (!k.open || !signal?.reads || signal.reads.some((part) => snapshot[part] == null)) continue;
    if (!asked.has(signal.id)) {
      const p = signal.propose(snapshot);
      asked.set(signal.id, p ? dedupeKey(signal.id, p.subject) : null);
    }
    if (asked.get(signal.id) !== k.dedupe) settled.push(k.dedupe);
  }
  return settled;
}

/** The known cards with these settled: no longer open, so their slots are free. */
export function withSettled(known: readonly KnownCard[], settled: readonly string[]): KnownCard[] {
  const gone = new Set(settled);
  return known.map((k) => (k.open && gone.has(k.dedupe) ? { ...k, open: false } : k));
}

/** How many new cards fit beside the ones still open. */
export function cardRoom(known: readonly KnownCard[]): number {
  return Math.max(0, MAX_CARDS - known.filter((k) => k.open).length);
}

export function collectCards(
  snapshot: Snapshot,
  known: KnownCard[],
  signals: readonly Signal[] = SIGNALS,
  quiet = QUIET,
): CandidateCard[] {
  return collectCandidates(snapshot, known, signals, quiet).slice(0, cardRoom(known));
}

/**
 * Every card that passes the rules, most confident first, before the budget cuts them
 * to the room left: the composer (compose.ts) picks among these, and collectCards keeps
 * the first that fit when it doesn't. Empty in quiet hours or with no room.
 */
export function collectCandidates(
  snapshot: Snapshot,
  known: KnownCard[],
  signals: readonly Signal[] = SIGNALS,
  quiet = QUIET,
): CandidateCard[] {
  if (inQuietHours(snapshot.now, quiet)) return [];
  if (cardRoom(known) <= 0) return [];
  const seen = new Set(known.map((k) => k.dedupe));

  const cards: CandidateCard[] = [];
  for (const signal of signals) {
    if (cooling(signal, known, snapshot.today)) continue;
    const p = signal.propose(snapshot);
    if (!p) continue;
    const card: CandidateCard = {
      signalId: signal.id,
      kind: signal.kind,
      space: signal.space,
      text: p.text,
      why: p.why,
      confidence: p.confidence,
      evidenceIds: p.evidenceIds,
      actionOp: signal.action,
      actionArgs: p.actionArgs,
      expiresAt: p.expiresAt,
      dedupe: dedupeKey(signal.id, p.subject),
    };
    if (seen.has(card.dedupe) || p.expiresAt <= snapshot.today || cardProblem(card)) continue;
    seen.add(card.dedupe);
    cards.push(card);
  }
  // Array.prototype.sort is stable, so equal confidence keeps the signal list's order.
  return cards.sort((a, b) => b.confidence - a.confidence);
}
