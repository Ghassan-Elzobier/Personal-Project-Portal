// Watches: rules the owner sets on /compass/memory ("tell me when protein is under my
// target three days running"), picked from a short list, each with a number. Code
// checks them over the run's snapshot; the model never makes or changes one. A watch
// that fires makes a card that outranks every model idea: it takes room first, and
// the composer words what is left (run.ts). Pure, so it is tested.

import { addDays, shortDate } from "../dates/week.ts";
import { proteinShortfall } from "../life/nutrition.ts";
import { dedupeKey } from "./collect.ts";
import type { CandidateCard, KnownCard, Snapshot } from "./types.ts";

export type WatchKind = "protein-low" | "no-gym" | "recall-ready";
export type Watch = { kind: WatchKind; threshold: number };

type WatchDef = {
  kind: WatchKind;
  /** How the page names it, with the number in braces. */
  label: string;
  /** The numbers the owner picks from. */
  choices: readonly number[];
  standard: number;
};

/** The short list the owner picks from, in the page's order. */
export const WATCHES: readonly WatchDef[] = [
  { kind: "protein-low", label: "Protein under my target {n} days running", choices: [2, 3, 4, 5, 7], standard: 3 },
  { kind: "no-gym", label: "No gym session for {n} days", choices: [3, 4, 5, 7, 10, 14], standard: 5 },
  { kind: "recall-ready", label: "{n} or more recall cards ready", choices: [10, 20, 30, 50, 100], standard: 20 },
];

export function watchDef(kind: string): WatchDef | undefined {
  return WATCHES.find((w) => w.kind === kind);
}

/** A watch the owner may set: on the list, with one of its numbers. */
export function isWatch(kind: unknown, threshold: unknown): kind is WatchKind {
  const def = typeof kind === "string" ? watchDef(kind) : undefined;
  return !!def && typeof threshold === "number" && def.choices.includes(threshold);
}

export function watchLabel(kind: WatchKind, n: number): string {
  return (watchDef(kind)?.label ?? kind).replace("{n}", String(n));
}

/** compass_memory_read's watches, skipping any not on the list. */
export function parseWatches(raw: unknown): Watch[] {
  const list = (raw as { watches?: unknown } | null)?.watches;
  if (!Array.isArray(list)) return [];
  return list.flatMap((x): Watch[] => {
    const r = (x ?? {}) as Record<string, unknown>;
    const def = typeof r.kind === "string" ? watchDef(r.kind) : undefined;
    const n = Number(r.threshold);
    return def && Number.isInteger(n) && n >= 1 ? [{ kind: def.kind, threshold: n }] : [];
  });
}

const signalOf = (kind: WatchKind) => `watch-${kind}`;

/** What a watch sees today, or null when it has nothing to say. Numbers are the code's. */
function fire(
  w: Watch,
  s: Snapshot,
): Omit<CandidateCard, "signalId" | "kind" | "confidence" | "dedupe" | "actionOp"> | null {
  const expiresAt = addDays(s.today, 1);
  switch (w.kind) {
    case "protein-low": {
      const n = s.nutrition;
      if (!n?.target) return null;
      const logged = new Map(n.days.map((d) => [d.day, d.protein]));
      for (let i = 1; i <= w.threshold; i++) {
        const protein = logged.get(addDays(s.today, -i));
        if (protein === undefined || proteinShortfall(protein, n.target) === 0) return null;
      }
      return {
        space: "life",
        text: `Protein was under your target on each of the last ${w.threshold} days. A look at the meals ahead?`,
        why: `You asked Compass to watch for protein under target ${w.threshold} days running.`,
        evidenceIds: Array.from({ length: w.threshold }, (_, i) => `meals:${addDays(s.today, -1 - i)}`),
        actionArgs: { href: "/life" },
        expiresAt,
      };
    }
    case "no-gym": {
      const days = (s.gym?.sessions ?? []).map((g) => g.day).filter((d) => d <= s.today);
      if (days.length === 0) return null;
      const last = days.sort().at(-1)!;
      if (addDays(last, w.threshold) > s.today) return null;
      return {
        space: "life",
        text: `The last gym session was on ${shortDate(last)}. Fancy an easy one when it suits you?`,
        why: `You asked Compass to say when there has been no gym session for ${w.threshold} days.`,
        evidenceIds: [`gym:${last}`],
        actionArgs: { href: "/life/gym" },
        expiresAt,
      };
    }
    case "recall-ready": {
      const due = s.attention?.reviewsDue ?? 0;
      if (due < w.threshold) return null;
      return {
        space: "work",
        text: `${due} recall cards are ready. A short review when you have a moment?`,
        why: `You asked Compass to say when ${w.threshold} or more recall cards are ready.`,
        evidenceIds: [`recall:${s.today}`],
        actionArgs: { href: "/study" },
        expiresAt,
      };
    }
  }
}

/** Days after a watch's card before it may speak again. */
const cooldown = (w: Watch) => (w.kind === "recall-ready" ? 2 : Math.max(2, Math.min(w.threshold, 7)));

/**
 * The cards today's watches make, in the list's order, at most `room`. A watch stays
 * quiet within its cooldown and when its card is already known.
 */
export function watchCards(
  s: Snapshot,
  watches: readonly Watch[],
  known: readonly KnownCard[],
  room: number,
): CandidateCard[] {
  const out: CandidateCard[] = [];
  for (const def of WATCHES) {
    if (out.length >= room) break;
    const w = watches.find((x) => x.kind === def.kind);
    if (!w) continue;
    const signalId = signalOf(w.kind);
    const since = addDays(s.today, -cooldown(w));
    if (known.some((k) => k.signalId === signalId && k.createdOn > since)) continue;
    const p = fire(w, s);
    if (!p) continue;
    const dedupe = dedupeKey(signalId, s.today);
    if (known.some((k) => k.dedupe === dedupe)) continue;
    out.push({ ...p, signalId, kind: "notify", confidence: 1, actionOp: "open", dedupe });
  }
  return out;
}
