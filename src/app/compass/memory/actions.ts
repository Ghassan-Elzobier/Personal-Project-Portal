"use server";

import { requireOwner } from "@/lib/auth/access";
import { FACT_MAX } from "@/lib/compass/memory";
import { isWatch, watchDef } from "@/lib/compass/watches";
import * as memory from "@/lib/portal/compass-memory";

// The owner's changes to Compass's memory: edit or delete a note, set or stop a watch.
// Each checks for the owner, and its input, before it saves.

type Result = { error?: string };

const factId = (id: unknown): number | null =>
  typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;

export async function editFact(id: number, fact: string): Promise<Result> {
  await requireOwner();
  const key = factId(id);
  const text = typeof fact === "string" ? fact.trim() : "";
  if (key === null) return { error: "That note has gone." };
  if (text.length < 1 || text.length > FACT_MAX) return { error: `Keep a note to 1 to ${FACT_MAX} characters.` };
  return memory.editFact(key, text);
}

export async function deleteFact(id: number): Promise<Result> {
  await requireOwner();
  const key = factId(id);
  return key === null ? { error: "That note has gone." } : memory.deleteFact(key);
}

export async function setWatch(kind: string, threshold: number): Promise<Result> {
  await requireOwner();
  if (!isWatch(kind, threshold)) return { error: "That watch isn't one Compass offers." };
  return memory.setWatch(kind, threshold);
}

export async function removeWatch(kind: string): Promise<Result> {
  await requireOwner();
  const def = watchDef(kind);
  return def ? memory.removeWatch(def.kind) : { error: "That watch isn't one Compass offers." };
}
