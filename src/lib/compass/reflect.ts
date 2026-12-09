import "server-only";
import { claudeBatchResults, claudeReady, sendClaudeBatch } from "../ai/claude";
import type { BatchAsk, BatchResult } from "../ai/batch";
import { AiError } from "../ai/messages";
import { timeZone } from "../config/env";
import { now } from "../dates/clock";
import { addDays, dateIn } from "../dates/week";
import { runAsCompassJob } from "../supabase/job";
import type { JobRefusal } from "../supabase/job-window";
import { cardRoom } from "./collect";
import { ideaAsk, ideaDue, ideaFacts, ideaFitsWeek, ideaPossible, checkIdea, readFacts } from "./idea";
import { loadSnapshot } from "./load";
import { checkMemory, factRows, hasNewAnswers, parseReflectRead, reflectAsk, reflectView } from "./memory";
import { cardRows, compassJobKey, parseRunRead } from "./runs";
import { batchCostOf, HAIKU, monthOf, pickBatchModel, SONNET, worstBatchCost, type ComposerModel } from "./spend";
import {
  batchCollected,
  batchSubmitted,
  CompassStoreError,
  readReflect,
  readRun,
  readSpend,
  storeCards,
  type BatchSpendRow,
} from "./store";

// Compass's nightly reflection, in two Vercel Cron calls (vercel.json):
// - in the evening, `sendReflection` sends a Message Batch: the recent answers to
//   cards, for Compass's memory (memory.ts), when there are new ones; and, at most once
//   a week, the week's facts for one idea (idea.ts). It records the batch with what it
//   may cost at most, which counts toward the month's cap until it is collected.
// - the next morning, `collectReflection` reads every batch out: one still running
//   waits for the next morning; one ended is checked by code, its facts stored, its
//   idea stored as a card when there is room, and its real cost recorded in place of
//   the reservation. A batch that can't be read is tried again the next day.
// It never blocks a run: the hourly runs read memory as it is. Results say only how it
// went, never a fact or a card's text.

export type SendResult =
  | { sent: false; code: JobRefusal | "NO_KEY" | "WAITING" | "NOTHING" | "CAPPED" | `AI:${string}` }
  | { sent: true; requests: number; model: ComposerModel };

export type CollectResult = { batches: number; collected: number; waiting: number; facts: number; ideas: number };

/** Batches still out before the evening sends no more. */
const MAX_OUT = 2;
/** A batch older than this is closed as failed: the API keeps results for 29 days, but a day is plenty. */
const GIVE_UP_DAYS = 7;

const refused = (e: unknown) => {
  if (e instanceof CompassStoreError && e.code === "REFUSED") return null;
  throw e;
};

export async function sendReflection(cronSecret: string): Promise<SendResult> {
  return runAsCompassJob(
    compassJobKey(cronSecret),
    async () => {
      const tz = timeZone();
      const date = dateIn(now(), tz);
      const raw = await readReflect(date).catch(refused);
      if (raw === null) return { sent: false, code: "NOT_REGISTERED" };
      if (!claudeReady()) return { sent: false, code: "NO_KEY" };
      const input = parseReflectRead(raw, tz);
      if (input.batches.length >= MAX_OUT) return { sent: false, code: "WAITING" };

      const asks: BatchAsk[] = [];
      const memoryDue = hasNewAnswers(input);
      const { known } = parseRunRead(await readRun(date), tz);
      // The batch is read tomorrow morning: no idea on the week's last evening.
      const ideaTime = ideaDue(known, date) && ideaFitsWeek(date, addDays(date, 1));
      const facts = ideaTime ? ideaFacts(await loadSnapshot()) : [];
      const ideaWanted = ideaPossible(facts);
      const requests = Number(memoryDue) + Number(ideaWanted);
      if (requests === 0) return { sent: false, code: "NOTHING" };

      const month = monthOf(date);
      const model = pickBatchModel(await readSpend(month), requests);
      if (!model) return { sent: false, code: "CAPPED" };
      if (memoryDue) asks.push({ customId: "memory", ask: reflectAsk(model, reflectView(date, input)) });
      if (ideaWanted) asks.push({ customId: "idea", ask: ideaAsk(model, date, facts) });

      let batchId: string;
      try {
        batchId = await sendClaudeBatch(asks);
      } catch (e) {
        if (e instanceof AiError) return { sent: false, code: `AI:${e.code}` };
        throw e;
      }
      const upto = Math.max(input.upto ?? 0, ...input.answers.map((a) => a.id));
      await batchSubmitted({
        batchId,
        day: date,
        month,
        model,
        reservedUsd: Math.round(worstBatchCost(model) * requests * 1_000_000) / 1_000_000,
        feedbackUpto: upto,
        view: ideaWanted ? { facts } : {},
      });
      return { sent: true, requests, model };
    },
    (code): SendResult => ({ sent: false, code }),
  );
}

const NO_USAGE = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };

/** One request's spend row: its real cost when the API said what it used, else its most. */
function spendRow(model: ComposerModel, r: BatchResult, outcome: BatchSpendRow["outcome"]): BatchSpendRow {
  const u = r.usage ?? NO_USAGE;
  const answered = "answer" in r;
  return {
    input_tokens: u.input,
    output_tokens: u.output,
    cache_write_tokens: u.cacheWrite,
    cache_read_tokens: u.cacheRead,
    // An errored or expired request is not billed; an answer with no usage counts at its most.
    cost_usd: r.usage ? batchCostOf(model, r.usage) : answered ? worstBatchCost(model) : 0,
    outcome,
  };
}

export async function collectReflection(cronSecret: string): Promise<CollectResult | { code: JobRefusal }> {
  return runAsCompassJob(
    compassJobKey(cronSecret),
    async () => {
      const tz = timeZone();
      const date = dateIn(now(), tz);
      const raw = await readReflect(date).catch(refused);
      if (raw === null) return { code: "NOT_REGISTERED" };
      const input = parseReflectRead(raw, tz);
      const result: CollectResult = { batches: input.batches.length, collected: 0, waiting: 0, facts: 0, ideas: 0 };

      for (const b of input.batches) {
        const model = b.model === SONNET || b.model === HAIKU ? b.model : null;
        let results: BatchResult[] | null = null;
        if (model) {
          try {
            results = await claudeBatchResults(b.batchId);
          } catch (e) {
            if (!(e instanceof AiError)) throw e;
          }
        }
        if (!results) {
          if (model && addDays(b.day, GIVE_UP_DAYS) > date) {
            result.waiting++;
            continue;
          }
          // Too old to wait for: closed as failed, its reservation counted as spent, to be safe.
          await batchCollected(b.id, date, null, [
            {
              input_tokens: 0,
              output_tokens: 0,
              cache_write_tokens: 0,
              cache_read_tokens: 0,
              cost_usd: b.reservedUsd,
              outcome: "failed",
            },
          ]);
          result.collected++;
          continue;
        }

        const spend: BatchSpendRow[] = [];
        let facts: unknown[] | null = null;
        const memory = results.find((r) => r.customId === "memory");
        if (memory) {
          // Checked against the answers the model was sent, read for the evening it was
          // sent: this morning's read has moved its 28-day window on by a day.
          const sent = b.day === date ? input : parseReflectRead(await readReflect(b.day), tz);
          const checked = "answer" in memory ? checkMemory(memory.answer, { today: date, input: sent }) : null;
          if (checked && "facts" in checked) facts = factRows(checked.facts);
          spend.push(spendRow(model!, memory, checked === null ? "failed" : "facts" in checked ? "used" : "dropped"));
        }
        const idea = results.find((r) => r.customId === "idea");
        if (idea) {
          let outcome: BatchSpendRow["outcome"] = "failed";
          if ("answer" in idea) {
            // Checked and deduped against the day its facts were written; dropped once
            // that week is over, since it speaks of "this week".
            const checked = checkIdea(idea.answer, { today: b.day, facts: readFacts(b.view) });
            const fits = ideaFitsWeek(b.day, date);
            outcome = "card" in checked && fits ? "used" : "dropped";
            if (fits && "card" in checked && checked.card) {
              const { known } = parseRunRead(await readRun(date), tz);
              // Watches and the day's own cards come first: the idea waits for room.
              if (cardRoom(known) > 0 && ideaDue(known, date))
                result.ideas += await storeCards(cardRows([checked.card]), null);
            }
          }
          spend.push(spendRow(model!, idea, outcome));
        }
        // A batch with only an idea in it reflected on nothing: an empty list, not a failure.
        const stored = await batchCollected(b.id, date, facts ?? (memory ? null : []), spend);
        result.collected++;
        result.facts += stored ?? 0;
      }
      return result;
    },
    (code): CollectResult | { code: JobRefusal } => ({ code }),
  );
}
