// What Compass's composer may spend on the Claude API, and which model it asks. Pure, so
// it is tested. The month is the owner's (src/lib/dates/clock.ts, in their time zone);
// every call is recorded in portal.compass_spend with its tokens and cost, and the
// month's total is read before each call:
// - below SWITCH_USD it asks Sonnet 5.5;
// - from SWITCH_USD it asks Haiku 5.5, about twenty times cheaper;
// - it never lets a call take the month past CAP_USD: once the next call could, it
//   asks nothing until the 1st, and the code-only cards are stored.

import type { Usage } from "../ai/messages.ts";

export const SONNET = "claude-sonnet-5-5";
export const HAIKU = "claude-haiku-5-5";
export type ComposerModel = typeof SONNET | typeof HAIKU;

/** From this month-to-date spend, in US dollars, the composer asks Haiku. */
export const SWITCH_USD = 16;
/** Spend never passes this in a month. */
export const CAP_USD = 20;

/**
 * US dollars per million tokens on the Claude API (December 2026), cache writes at the
 * 5-minute rate. Haiku's are for prompts up to 100K tokens, which the composer never reaches.
 */
export const PRICES: Record<ComposerModel, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  [SONNET]: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  [HAIKU]: { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
};

/** The most the composer sends (system and data, in tokens) and lets each model answer with. */
export const MAX_INPUT_TOKENS = 12_000;
export const MAX_OUTPUT_TOKENS: Record<ComposerModel, number> = { [SONNET]: 4000, [HAIKU]: 1500 };

/** What a call cost, in US dollars, to the millionth. */
export function costOf(model: ComposerModel, usage: Usage): number {
  const p = PRICES[model];
  const micro =
    usage.input * p.input + usage.output * p.output + usage.cacheWrite * p.cacheWrite + usage.cacheRead * p.cacheRead;
  return Math.round(micro) / 1_000_000;
}

/** The most one call can cost: every input token written to the cache, and a full answer. */
export function worstCost(model: ComposerModel): number {
  return costOf(model, { input: 0, output: MAX_OUTPUT_TOKENS[model], cacheWrite: MAX_INPUT_TOKENS, cacheRead: 0 });
}

/** Which model to ask with this much spent this month, or null to ask none until the 1st. */
export function pickModel(spentUsd: number): ComposerModel | null {
  if (!Number.isFinite(spentUsd) || spentUsd < 0) return null;
  if (spentUsd < SWITCH_USD && spentUsd + worstCost(SONNET) <= CAP_USD) return SONNET;
  if (spentUsd + worstCost(HAIKU) <= CAP_USD) return HAIKU;
  return null;
}

/** The first day of the owner's month that `today` (YYYY-MM-DD, their time zone) falls in. */
export function monthOf(today: string): string {
  return `${today.slice(0, 7)}-01`;
}
