import "server-only";
import { revalidatePath } from "next/cache";
import { addDays } from "../dates/week";
import { today } from "../dates/today";
import { createClient } from "../supabase/server";
import { parseCards, type CompassCard, type DismissReason } from "./compass-cards";

// Compass for the pages: the open cards, and the owner's answers to them. Compass
// suggests and the owner acts: nothing here makes a card or acts on one; the
// card's action runs through its page's own server action (src/app/compass/actions.ts).
// The RPCs are the owner's alone (supabase/migrations/*_compass_inbox.sql), so
// callers check for the owner first.

type Result = { error?: string };

/** The pages that list cards: an answer changes both at once. */
const PAGES = ["/", "/compass"];

function refresh() {
  for (const page of PAGES) revalidatePath(page);
}

/** Today's open cards, most sure first. Never throws: a failed read says so instead. */
export async function loadCompass(): Promise<
  { cards: CompassCard[]; today: string; error?: undefined } | { error: string }
> {
  const day = today();
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("compass_open_cards", { p_today: day });
    if (error) throw error;
    return { cards: parseCards(data), today: day };
  } catch {
    return { error: "Compass's suggestions could not be read. Try again in a minute." };
  }
}

/** One open card, read fresh, so a tap acts on what is stored now and not on what the page showed. */
export async function openCard(id: number): Promise<CompassCard | null> {
  const loaded = await loadCompass();
  if (loaded.error !== undefined) return null;
  return loaded.cards.find((c) => c.id === id) ?? null;
}

async function feedback(id: number, outcome: "acted" | "dismissed" | "less_like_this", reason: string | null) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("compass_record_feedback", { p_card: id, p_outcome: outcome, p_reason: reason });
  refresh();
  return error ? { error: "That answer didn't save. Try again." } : {};
}

/** Closes a card the owner acted on. Call it after the action worked. */
export function recordActed(id: number): Promise<Result> {
  return feedback(id, "acted", null);
}

/** Dismisses a card, with the owner's reason when they gave one. */
export function dismissCard(id: number, reason: DismissReason | null): Promise<Result> {
  return feedback(id, "dismissed", reason);
}

/** Dismisses a card and tells later runs to offer fewer like it. */
export function lessLikeThis(id: number): Promise<Result> {
  return feedback(id, "less_like_this", null);
}

/** Hides a card until tomorrow, when the next run looks again. */
export async function snoozeCard(id: number): Promise<Result> {
  const day = today();
  const supabase = await createClient();
  const { error } = await supabase.rpc("compass_snooze", { p_card: id, p_until: addDays(day, 1), p_today: day });
  refresh();
  return error ? { error: "That didn't save. Try again." } : {};
}
