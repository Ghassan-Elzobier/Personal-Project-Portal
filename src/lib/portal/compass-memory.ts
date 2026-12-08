import "server-only";
import { revalidatePath } from "next/cache";
import { parseRemembered, type Remembered } from "../compass/memory";
import { parseWatches, type Watch, type WatchKind } from "../compass/watches";
import { today } from "../dates/today";
import { createClient } from "../supabase/server";

// Compass's memory for /compass/memory: the facts it learned, which the owner reads,
// edits and deletes, and the watches the owner sets. The RPCs are the owner's alone
// (supabase/migrations/20261208220000_compass_memory.sql), so callers check for the
// owner first. Fact text is personal: errors say what failed, never what a fact says.

type Result = { error?: string };

const PAGE = "/compass/memory";

/** The remembered facts and the watches set. Never throws: a failed read says so instead. */
export async function loadMemory(): Promise<
  { facts: Remembered[]; watches: Watch[]; error?: undefined } | { error: string }
> {
  try {
    const { data, error } = await (await createClient()).rpc("compass_memory_read", { p_today: today() });
    if (error) throw error;
    return { facts: parseRemembered(data), watches: parseWatches(data) };
  } catch {
    return { error: "Compass's memory could not be read. Try again in a minute." };
  }
}

async function call(name: string, args: Record<string, unknown>, failed: string): Promise<Result> {
  const { error } = await (await createClient()).rpc(name, args);
  revalidatePath(PAGE);
  return error ? { error: failed } : {};
}

export function editFact(id: number, fact: string): Promise<Result> {
  return call("compass_memory_edit", { p_id: id, p_fact: fact }, "That note didn't save. Try again.");
}

export function deleteFact(id: number): Promise<Result> {
  return call("compass_memory_delete", { p_id: id }, "That note wasn't deleted. Try again.");
}

export function setWatch(kind: WatchKind, threshold: number): Promise<Result> {
  return call("compass_watch_set", { p_kind: kind, p_threshold: threshold }, "That watch didn't save. Try again.");
}

export function removeWatch(kind: WatchKind): Promise<Result> {
  return call("compass_watch_remove", { p_kind: kind }, "That watch didn't stop. Try again.");
}
