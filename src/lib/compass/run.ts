import "server-only";
import { timeZone } from "../config/env";
import { now } from "../dates/clock";
import { dateIn, zonedParts } from "../dates/week";
import { askClaudeUsage, claudeReady } from "../ai/claude";
import { keyHash } from "../money/keys";
import { runAsCompassJob } from "../supabase/job";
import type { JobRefusal } from "../supabase/job-window";
import { cardRoom, collectCandidates, inQuietHours, settleable, withSettled } from "./collect";
import { composeCards, type Composed } from "./compose";
import { loadSnapshot } from "./load";
import { memoryNotes, parseRemembered } from "./memory";
import { cardRows, compassJobKey, parseRunRead, runReason, type Slot } from "./runs";
import { pushCards } from "./push-send";
import { monthOf } from "./spend";
import { parseWatches, watchCards } from "./watches";
import {
  CompassStoreError,
  jobKeyRegistered,
  readMemory,
  readRun,
  readSpend,
  recordSpend,
  registerJobKey,
  settleCards,
  storeCards,
} from "./store";

// One scheduled Compass run (/api/compass/run): read what Compass already said and the
// events waiting, decide whether this hour acts (runs.ts), build today's snapshot from
// Today's own reads, find the cards worth showing (collectCandidates), let the composer
// pick, rank and word the few to store (compose.ts: one Claude call, checked by code,
// within the month's spend cap; without a key, over the cap or on any failure, the
// code's own cards), and store them. The owner's watches (watches.ts) are checked first
// and their cards outrank the composer's; Compass's memory (memory.ts) is given to the
// composer as notes. Before any of that, the open cards whose signal no longer proposes
// them are settled (settleable in collect.ts): done another way, they close and free
// their slots. Called twice in the same hour, it stores nothing new: the cards
// it made are known by then, and their dedupe keys are skipped by the database. Of the
// cards it stores, a bill going out or food best eaten today is pushed to the owner's
// phone when they turned push on (push.ts, push-send.ts).

export type RunResult =
  | { ran: false; code: "NOT_NOW" | JobRefusal }
  | {
      ran: true;
      reason: Slot | "events";
      cards: number;
      stored: number;
      /** Open cards closed because their reason had passed. */
      settled: number;
      pushed: number;
      by: Composed["by"];
      why?: Composed["why"];
    };

export async function runCompass(cronSecret: string): Promise<RunResult> {
  return runAsCompassJob(
    compassJobKey(cronSecret),
    async () => {
      const tz = timeZone();
      const at = now();
      const date = dateIn(at, tz);
      const read = await readRun(date).catch((e: unknown) => {
        if (e instanceof CompassStoreError && e.code === "REFUSED") return null;
        throw e;
      });
      // Refused: the owner has not registered this deployment's key yet.
      if (read === null) return { ran: false, code: "NOT_REGISTERED" };
      const { known: before, events } = parseRunRead(read, tz);
      const reason = runReason(zonedParts(at, tz).minutes, events);
      if (!reason) return { ran: false, code: "NOT_NOW" };

      // Memory is a help, not a need: a run without it goes on as before.
      const memory = await readMemory(date).catch(() => null);
      const snapshot = await loadSnapshot();
      // Cards whose reason has passed (done from another page) close first, freeing
      // their slots for this run. It never throws: on failure the run goes on as before.
      const due = settleable(snapshot, before);
      const settled =
        due.length > 0
          ? await settleCards(due).then(
              () => due,
              () => [],
            )
          : [];
      const known = withSettled(before, settled);
      const month = monthOf(date);
      const room = cardRoom(known);
      // The owner's watches outrank every model idea: their cards take room first.
      const watched = inQuietHours(snapshot.now) ? [] : watchCards(snapshot, parseWatches(memory), known, room);
      const taken = new Set(watched.map((c) => c.dedupe));
      const composed = await composeCards(
        {
          snapshot,
          candidates: collectCandidates(snapshot, known).filter((c) => !taken.has(c.dedupe)),
          known,
          room: room - watched.length,
          notes: memoryNotes(parseRemembered(memory)),
        },
        {
          ask: claudeReady() ? askClaudeUsage : null,
          spent: () => readSpend(month),
          record: (r) => recordSpend(month, r),
        },
      );
      const { by, why } = composed;
      const cards = [...watched, ...composed.cards];
      const stored = await storeCards(cardRows(cards), events.at(-1)?.id ?? null);
      // The urgent new ones also reach the owner's phone, when push is on (push.ts). It
      // never throws: the cards are in the inbox already.
      const pushed = stored > 0 ? await pushCards({ cronSecret, cards, known, date, now: snapshot.now }) : 0;
      return {
        ran: true,
        reason,
        cards: cards.length,
        stored,
        settled: settled.length,
        pushed,
        by,
        ...(why ? { why } : {}),
      };
    },
    (code): RunResult => ({ ran: false, code }),
  );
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
