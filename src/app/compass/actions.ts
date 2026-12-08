"use server";

import { requireOwner } from "@/lib/auth/access";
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
