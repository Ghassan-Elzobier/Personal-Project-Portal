"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth/access";
import { makeMetricsKey as newMetricsKey } from "@/lib/compass/metrics-key";
import { forgetMetricsKey, registerMetricsKey } from "@/lib/compass/store";
import { reportCaught } from "@/lib/errors/report-caught";
import { today } from "@/lib/portal/data";
import * as compass from "@/lib/portal/compass";
import { checkAction, isDismissReason } from "@/lib/portal/compass-cards";
import { setLighterWeek } from "../life/actions";
import { moveBlock } from "../schedule/actions";

// The owner's taps on a Compass card. Acting runs the card's existing server action,
// which makes its own owner check, after the stored args are read again
// (checkAction); only an action that worked closes the card as acted on.

type Result = { error?: string; href?: string };

const cardId = (id: unknown): number | null =>
  typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;

export async function actOnCard(id: number): Promise<Result> {
  await requireOwner();
  const card = cardId(id) === null ? null : await compass.openCard(id);
  if (!card) return { error: "That suggestion has gone. Nothing changed." };
  const run = checkAction(card, today());
  if ("error" in run) return { error: run.error };

  let done: { error?: string } = {};
  if (run.op === "schedule.move-block") done = await moveBlock(run.move);
  else if (run.op === "gym.lighter-week") done = await setLighterWeek(run.day);
  if (done.error) return { error: done.error };

  const saved = await compass.recordActed(card.id);
  if (saved.error) return saved;
  return run.op === "open" ? { href: run.href } : {};
}

export async function snoozeCard(id: number): Promise<Result> {
  await requireOwner();
  const card = cardId(id);
  return card === null ? { error: "That suggestion has gone." } : compass.snoozeCard(card);
}

export async function dismissCard(id: number, reason: string | null): Promise<Result> {
  await requireOwner();
  const card = cardId(id);
  if (card === null) return { error: "That suggestion has gone." };
  return compass.dismissCard(card, isDismissReason(reason) ? reason : null);
}

export async function lessLikeThis(id: number): Promise<Result> {
  await requireOwner();
  const card = cardId(id);
  return card === null ? { error: "That suggestion has gone." } : compass.lessLikeThis(card);
}

/**
 * Lets R&D see Compass's counts: a new key, registered by its sha256 in place of any
 * older one, and handed back once for the owner to copy into GitHub. The key reads
 * counts per signal and nothing else (public.compass_metrics).
 */
export async function makeMetricsKey(): Promise<{ error?: string; secret?: string }> {
  await requireOwner();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return { error: "The database isn't set up here." };
  const { secret, hash } = newMetricsKey(url, anon);
  try {
    await registerMetricsKey(hash);
  } catch (e) {
    await reportCaught(e, { route: "/compass", context: "metrics key" });
    return { error: "The key could not be made. Try again in a minute." };
  }
  revalidatePath("/compass");
  return { secret };
}

/** Stops R&D reading Compass's counts: the key in GitHub stops working at once. */
export async function stopMetricsKey(): Promise<{ error?: string }> {
  await requireOwner();
  try {
    await forgetMetricsKey();
  } catch (e) {
    await reportCaught(e, { route: "/compass", context: "metrics key" });
    return { error: "That didn't save. Try again." };
  }
  revalidatePath("/compass");
  return {};
}
