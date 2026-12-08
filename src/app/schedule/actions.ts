"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth/access";
import { registerRuns } from "@/lib/compass/run";
import { cronSecret } from "@/lib/config/env";
import { reportCaught } from "@/lib/errors/report-caught";
import * as ops from "@/lib/portal/operations";
import { createClient } from "@/lib/supabase/server";

export type ActionResult = { error?: string };

const plain = ({ error }: ActionResult): ActionResult => (error ? { error } : {});

export async function scheduleTask(input: {
  gid: string;
  date: string;
  start: number;
  duration: number;
}): Promise<ActionResult> {
  await requireOwner();
  const result = await ops.scheduleTask(input);
  return result.error ? { error: result.error } : result.warning ? { error: result.warning } : {};
}

export async function addStudySession(input: {
  gid: string;
  date: string;
  start: number;
  duration: number;
}): Promise<ActionResult> {
  await requireOwner();
  return plain(await ops.addStudySession(input));
}

export async function syncStudyCalendar(): Promise<Awaited<ReturnType<typeof ops.syncStudyCalendar>>> {
  await requireOwner();
  return ops.syncStudyCalendar();
}

export async function unscheduleTask(input: { gid: string; date: string }): Promise<ActionResult> {
  await requireOwner();
  return ops.unscheduleTask(input);
}

export async function addLifeBlock(input: {
  kind: string;
  title: string;
  date: string;
  start: number;
  duration: number;
  repeat: string;
}): Promise<ActionResult> {
  await requireOwner();
  return ops.addLifeBlock(input);
}

export async function moveBlock(input: {
  source: "asana" | "session" | "google";
  id: string;
  date: string;
  start: number;
  duration: number;
}): Promise<ActionResult> {
  await requireOwner();
  if (input.source === "asana") return scheduleTask({ gid: input.id, ...input });
  return ops.moveLifeBlockTo(input);
}

export async function removeLifeBlock(input: { id: string; wholeSeries: boolean }): Promise<ActionResult> {
  await requireOwner();
  return ops.removeLifeBlock(input);
}

export async function disconnectGoogle(): Promise<void> {
  await requireOwner();
  const supabase = await createClient();
  await supabase.rpc("clear_google_connection");
  revalidatePath("/schedule");
}

/** Lets Compass's scheduled runs in: registers this deployment's job key, worked out from CRON_SECRET. */
export async function turnOnCompassRuns(): Promise<ActionResult> {
  await requireOwner();
  const secret = cronSecret();
  if (!secret) return { error: "Add CRON_SECRET in Vercel first, then redeploy." };
  try {
    await registerRuns(secret);
  } catch (e) {
    await reportCaught(e, { route: "/schedule", context: "compass runs" });
    return { error: "Compass could not be turned on. Try again in a minute." };
  }
  revalidatePath("/schedule");
  return {};
}
