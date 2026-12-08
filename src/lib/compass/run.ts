import "server-only";
import { timeZone } from "../config/env";
import { now } from "../dates/clock";
import { dateIn, zonedParts } from "../dates/week";
import { keyHash } from "../money/keys";
import { runAsCompassJob } from "../supabase/job";
import { collectCards } from "./collect";
import { loadSnapshot } from "./load";
import { cardRows, compassJobKey, parseRunRead, runReason, type Slot } from "./runs";
import { CompassStoreError, jobKeyRegistered, readRun, registerJobKey, storeCards } from "./store";

// One scheduled Compass run (/api/compass/run): read what Compass already said and the
// events waiting, decide whether this hour acts (runs.ts), build today's snapshot from
// Today's own reads, keep the few cards worth showing (collectCards), and store them.
// No model is asked. Called twice in the same hour, it stores nothing new: the cards
// it made are known by then, and their dedupe keys are skipped by the database.

export type RunResult =
  | { ran: false; code: "NOT_NOW" | "NOT_REGISTERED" }
  | { ran: true; reason: Slot | "events"; cards: number; stored: number };

export async function runCompass(cronSecret: string): Promise<RunResult> {
  return runAsCompassJob(compassJobKey(cronSecret), async () => {
    const tz = timeZone();
    const at = now();
    const date = dateIn(at, tz);
    const read = await readRun(date).catch((e: unknown) => {
      if (e instanceof CompassStoreError && e.code === "REFUSED") return null;
      throw e;
    });
    // Refused: the owner has not registered this deployment's key yet.
    if (read === null) return { ran: false, code: "NOT_REGISTERED" };
    const { known, events } = parseRunRead(read, tz);
    const reason = runReason(zonedParts(at, tz).minutes, events);
    if (!reason) return { ran: false, code: "NOT_NOW" };

    const cards = collectCards(await loadSnapshot(), known);
    const stored = await storeCards(cardRows(cards), events.at(-1)?.id ?? null);
    return { ran: true, reason, cards: cards.length, stored };
  });
}

/** Whether this deployment's runs are let in: null when CRON_SECRET is not set. Owner's session. */
export async function runsRegistered(cronSecret: string | null): Promise<boolean | null> {
  if (!cronSecret) return null;
  return jobKeyRegistered(keyHash(compassJobKey(cronSecret)));
}

/** Lets this deployment's runs in: registers the job key's sha256, worked out here. Owner's session. */
export async function registerRuns(cronSecret: string): Promise<void> {
  await registerJobKey(keyHash(compassJobKey(cronSecret)));
}
