// Card wording, kept kind and safe. Text from outside the portal (payee names, task
// titles, companies) is untrusted: `outside` shortens it and strips links before it
// goes in a card. `cardProblem` checks a finished card against the table's limits and
// the tone rules (.claude/rules/compass.md): no exclamation marks, streaks, scores,
// guilt or urgency.

import type { CandidateCard } from "./types.ts";

/** Untrusted text from outside the portal, made safe for a card: no links, one line, short. */
export function outside(text: string | null | undefined, max = 60): string {
  const plain = (text ?? "")
    .replace(/https?:\/\/\S+|www\.\S+/gi, "")
    .replace(/[\u0000-\u001f\u007f!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

/** Words a supportive card never uses. */
const HARSH =
  /!|\b(streaks?|scores?|failed|fail|missed|overdue|urgent|urgently|hurry|asap|immediately|don't forget|last chance|only \d+ left)\b/i;

/** Whether wording breaks the tone rules: an exclamation, a streak, a score, guilt or urgency. */
export function harsh(text: string): boolean {
  return HARSH.test(text);
}

/** Why a card can't be stored or shown, or null when it can. */
export function cardProblem(c: CandidateCard): string | null {
  if (!/^[a-z0-9-]{1,60}$/.test(c.signalId)) return `Signal id '${c.signalId}' is not kebab-case.`;
  if (!/^[a-z0-9-]{1,40}$/.test(c.space)) return `Space '${c.space}' is not kebab-case.`;
  const text = c.text.trim();
  const why = c.why.trim();
  if (text.length < 1 || text.length > 300) return "The text must be 1 to 300 characters.";
  if (why.length < 1 || why.length > 500) return "The why must be 1 to 500 characters.";
  if (HARSH.test(text) || HARSH.test(why)) return "The wording is not relaxed and supportive.";
  if (!(c.confidence >= 0 && c.confidence <= 1)) return "Confidence must be between 0 and 1.";
  if (c.evidenceIds.length > 20) return "At most 20 evidence ids.";
  if (c.dedupe.length < 3 || c.dedupe.length > 120) return "The dedupe key must be 3 to 120 characters.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.expiresAt)) return `Expiry '${c.expiresAt}' is not a day.`;
  return null;
}
