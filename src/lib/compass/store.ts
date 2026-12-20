import "server-only";
import { anonClient } from "../supabase/anon";
import { createClient } from "../supabase/server";
import type { SpendRecord } from "./compose";
import type { cardRows } from "./runs";

// Compass's own rows: the run's state, its cards, and the job key's registration
// (supabase/migrations/20261208173000_compass_runs.sql). Nothing here touches the
// owner's data. Refusals and failures come back as a CompassStoreError with a code.

export class CompassStoreError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

function fail(name: string, error: { code?: string; message: string }): never {
  throw new CompassStoreError(
    `Compass '${name}' failed`,
    error.code === "42501" ? "REFUSED" : (error.code ?? "UNKNOWN"),
  );
}

/** The known cards and waiting events: as the owner, or inside a run as the job (read-only). */
export async function readRun(today: string): Promise<unknown> {
  const { data, error } = await (await createClient()).rpc("compass_run_read", { p_today: today });
  if (error) fail("compass_run_read", error);
  return data;
}

/** Stores a run's cards (a repeat is skipped) and takes the events up to `upto`. Only a run's job key may. */
export async function storeCards(cards: ReturnType<typeof cardRows>, upto: number | null): Promise<number> {
  const { data, error } = await anonClient().rpc("compass_store_cards", { p_cards: cards, p_events_upto: upto });
  if (error) fail("compass_store_cards", error);
  return Number(data ?? 0);
}

/** Settles the open cards with these dedupe keys, whose reason has passed. Only a run's job key may. */
export async function settleCards(dedupes: readonly string[]): Promise<number> {
  const { data, error } = await anonClient().rpc("compass_settle_cards", { p_dedupes: [...dedupes] });
  if (error) fail("compass_settle_cards", error);
  return Number(data ?? 0);
}

/** This month's spend on the composer, in US dollars: as the owner, or inside a run as the job (read-only). */
export async function readSpend(month: string): Promise<number> {
  const { data, error } = await (await createClient()).rpc("compass_spend_month", { p_month: month });
  if (error) fail("compass_spend_month", error);
  const total = Number(data);
  if (!Number.isFinite(total)) throw new CompassStoreError("Compass spend unreadable", "BAD_TOTAL");
  return total;
}

/** Records one composer call's tokens and cost in its month. Only a run's job key may. */
export async function recordSpend(month: string, r: SpendRecord): Promise<void> {
  const { error } = await anonClient().rpc("compass_record_spend", {
    p_month: month,
    p_model: r.model,
    p_input_tokens: r.usage.input,
    p_output_tokens: r.usage.output,
    p_cache_write_tokens: r.usage.cacheWrite,
    p_cache_read_tokens: r.usage.cacheRead,
    p_cost_usd: r.costUsd,
    p_outcome: r.outcome,
  });
  if (error) fail("compass_record_spend", error);
}

/** Whether the job key with this sha256 is registered. The owner's session only. */
export async function jobKeyRegistered(hash: string): Promise<boolean> {
  const { data, error } = await (await createClient()).rpc("compass_job_registered", { p_hash: hash });
  if (error) fail("compass_job_registered", error);
  return data === true;
}

/** Registers the job key's sha256, replacing an older one. The owner's session only. */
export async function registerJobKey(hash: string): Promise<void> {
  const { error } = await (
    await createClient()
  ).rpc("job_key_set", {
    p_hash: hash,
    p_scope: "compass",
    p_label: "Compass runs",
  });
  if (error) fail("job_key_set", error);
}

/** Whether R&D's key to Compass's counts is registered, and when it last read. The owner's session only. */
export async function metricsKeyStatus(): Promise<{ registered: boolean; lastUsedAt: string | null }> {
  const { data, error } = await (await createClient()).rpc("compass_metrics_key");
  if (error) fail("compass_metrics_key", error);
  const v = (data ?? {}) as { registered?: unknown; last_used_at?: unknown };
  return { registered: v.registered === true, lastUsedAt: typeof v.last_used_at === "string" ? v.last_used_at : null };
}

/** Registers R&D's key to Compass's counts by its sha256, replacing an older one. The owner's session only. */
export async function registerMetricsKey(hash: string): Promise<void> {
  const { error } = await (
    await createClient()
  ).rpc("job_key_set", {
    p_hash: hash,
    p_scope: "compass-metrics",
    p_label: "R&D counts",
  });
  if (error) fail("job_key_set", error);
}

/** Stops R&D reading Compass's counts: forgets its key. The owner's session only. */
export async function forgetMetricsKey(): Promise<void> {
  const { error } = await (await createClient()).rpc("compass_metrics_key_forget");
  if (error) fail("compass_metrics_key_forget", error);
}

// ---------------------------------------------------------------------------
// Memory, watches and the nightly reflection's batches
// (supabase/migrations/20261208220000_compass_memory.sql). Fact text is the owner's
// personal data: it never goes in an error message, only the RPC's name and code.
// ---------------------------------------------------------------------------

/** The remembered facts and the watches: as the owner, or inside a run as the job (read-only). */
export async function readMemory(today: string): Promise<unknown> {
  const { data, error } = await (await createClient()).rpc("compass_memory_read", { p_today: today });
  if (error) fail("compass_memory_read", error);
  return data;
}

/** What the reflection reads: recent answers, keys remembered and deleted, batches out. */
export async function readReflect(today: string): Promise<unknown> {
  const { data, error } = await (await createClient()).rpc("compass_reflect_read", { p_today: today });
  if (error) fail("compass_reflect_read", error);
  return data;
}

/** Records a batch just sent, with what it may cost at most. Only the job key may. */
export async function batchSubmitted(b: {
  batchId: string;
  day: string;
  month: string;
  model: string;
  reservedUsd: number;
  feedbackUpto: number;
  view: Record<string, unknown>;
}): Promise<number> {
  const { data, error } = await anonClient().rpc("compass_batch_submitted", {
    p_batch_id: b.batchId,
    p_day: b.day,
    p_month: b.month,
    p_model: b.model,
    p_reserved_usd: b.reservedUsd,
    p_feedback_upto: b.feedbackUpto,
    p_view: b.view,
  });
  if (error) fail("compass_batch_submitted", error);
  return Number(data);
}

export type BatchSpendRow = {
  input_tokens: number;
  output_tokens: number;
  cache_write_tokens: number;
  cache_read_tokens: number;
  cost_usd: number;
  outcome: "used" | "dropped" | "failed";
};

/** Closes a batch: its facts (null when it failed) and what it really cost. Only the job key may. */
export async function batchCollected(
  id: number,
  today: string,
  facts: unknown[] | null,
  spend: BatchSpendRow[],
): Promise<number | null> {
  const { data, error } = await anonClient().rpc("compass_batch_collected", {
    p_batch: id,
    p_today: today,
    p_facts: facts,
    p_spend: spend,
  });
  if (error) fail("compass_batch_collected", error);
  return data === null ? null : Number(data);
}
