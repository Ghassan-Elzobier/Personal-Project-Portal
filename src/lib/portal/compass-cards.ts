// Compass cards as the pages show them, and the check a tap runs before it acts.
// Pure: src/lib/portal/compass.ts reads the cards and records the owner's answers.
//
// A card's stored action is never trusted (.claude/rules/compass.md): before a tap
// runs it, `checkAction` reads the op against CARD_ACTIONS and its args against what
// that op's server action takes, today, so a stale or malformed card says so and
// changes nothing.

import { CARD_ACTIONS, type CardAction } from "../compass/types.ts";
import { addDays, isDay, weekdayIndex } from "../dates/week.ts";

/** An open card, as compass_open_cards returns it. */
export type CompassCard = {
  id: number;
  signalId: string;
  space: string;
  text: string;
  why: string;
  confidence: number;
  actionOp: string | null;
  actionArgs: Record<string, unknown>;
  createdAt: string;
};

/** Today shows this many at most: the rest wait on /compass. */
export const TODAY_CARDS = 3;

/** Why the owner dismissed a card, all optional (portal.compass_feedback.reason). */
export const DISMISS_REASONS = [
  { key: "not_useful", label: "Not useful" },
  { key: "wrong", label: "Wrong" },
  { key: "bad_timing", label: "Bad timing" },
] as const;
export type DismissReason = (typeof DISMISS_REASONS)[number]["key"];

export function isDismissReason(value: unknown): value is DismissReason {
  return DISMISS_REASONS.some((r) => r.key === value);
}

const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** The RPC's rows as cards, skipping any it cannot read. Most sure first, then oldest. */
export function parseCards(data: unknown): CompassCard[] {
  if (!Array.isArray(data)) return [];
  const cards = data.flatMap((raw): CompassCard[] => {
    const r = record(raw);
    const id = Number(r.id);
    if (!Number.isSafeInteger(id) || typeof r.text !== "string" || typeof r.why !== "string") return [];
    return [
      {
        id,
        signalId: String(r.signal_id ?? ""),
        space: String(r.space ?? ""),
        text: r.text,
        why: r.why,
        confidence: Number(r.confidence) || 0,
        actionOp: typeof r.action_op === "string" ? r.action_op : null,
        actionArgs: record(r.action_args),
        createdAt: String(r.created_at ?? ""),
      },
    ];
  });
  return cards.sort((a, b) => b.confidence - a.confidence || a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
}

/** What a checked tap runs. */
export type CardRun =
  | { op: "open"; href: string }
  | {
      op: "schedule.move-block";
      move: { source: "asana" | "session" | "google"; id: string; date: string; start: number; duration: number };
    }
  | { op: "gym.lighter-week"; day: string };

const STALE = "This suggestion is out of date, so nothing changed. Dismiss it, or do it from its page.";

/** A path inside the portal: one leading slash, no scheme, no backslashes, no other host. */
function portalPath(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 300) return null;
  if (!v.startsWith("/") || v.startsWith("//") || v.includes("\\") || /[\s<>]/.test(v)) return null;
  return v;
}

const whole = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;

/**
 * Reads a card's stored action as today's tap would run it, or says why it can't.
 * Every arg is checked again here, whatever the run that stored it checked.
 */
export function checkAction(
  card: Pick<CompassCard, "actionOp" | "actionArgs">,
  today: string,
): CardRun | { error: string } {
  const op = card.actionOp;
  if (!op || !(CARD_ACTIONS as readonly string[]).includes(op)) return { error: STALE };
  const a = card.actionArgs;
  switch (op as CardAction) {
    case "open": {
      const href = portalPath(a.href);
      return href ? { op: "open", href } : { error: STALE };
    }
    case "schedule.move-block": {
      const source = a.source === "asana" || a.source === "session" || a.source === "google" ? a.source : null;
      const id = typeof a.id === "string" && a.id.length > 0 && a.id.length <= 200 ? a.id : null;
      const date = isDay(a.date) && a.date >= today ? a.date : null;
      const start = whole(a.start, 0, 24 * 60 - 5);
      const duration = whole(a.duration, 5, 12 * 60);
      if (!source || !id || !date || start === null || duration === null || start + duration > 24 * 60)
        return { error: STALE };
      return { op: "schedule.move-block", move: { source, id, date, start, duration } };
    }
    case "gym.lighter-week": {
      // The signal offers this week's lighter week; a card from a past week is stale.
      const monday = addDays(today, -weekdayIndex(today));
      const day = isDay(a.day) && a.day <= today && a.day >= monday ? a.day : null;
      return day ? { op: "gym.lighter-week", day } : { error: STALE };
    }
  }
}

/** What the card's main button says: an offer, never an order. */
export function actionLabel(op: string | null): string {
  if (op === "schedule.move-block") return "Move it";
  if (op === "gym.lighter-week") return "Take a lighter week";
  return "Take a look";
}
