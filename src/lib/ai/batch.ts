// The Message Batches API: several JSON asks sent at once, answered within a day at
// half the price. For work that can wait overnight (Compass's nightly reflection).
// Pure apart from the fetcher it is given, so it is tested with a fake one;
// src/lib/ai/claude.ts gives it the key and the real fetch.
//
// Each request is built as askJson builds one (jsonRequest): no tools, the answer held
// to a schema. As in messages.ts, failures are codes only and nothing Claude read or
// answered is ever logged. Results are read from the API's own address for the batch,
// built here from a checked id, never from a URL the reply names.

import {
  AiError,
  API_VERSION,
  jsonRequest,
  readReply,
  readUsage,
  type Connection,
  type JsonAsk,
  type Usage,
} from "./messages.ts";

const TIMEOUT_MS = 30_000;
const BATCH_ID = /^msgbatch_[A-Za-z0-9_-]{1,100}$/;
const CUSTOM_ID = /^[a-zA-Z0-9_-]{1,64}$/;

export type BatchAsk = { customId: string; ask: JsonAsk };

/** One request's outcome: its JSON, or why there is none; with what it used when billed. */
export type BatchResult =
  { customId: string; answer: unknown; usage: Usage | null } | { customId: string; error: string; usage: Usage | null };

export function isBatchId(id: unknown): id is string {
  return typeof id === "string" && BATCH_ID.test(id);
}

/** The request body for a batch: each ask as its own Messages request. */
export function batchRequest(asks: readonly BatchAsk[]) {
  for (const a of asks) if (!CUSTOM_ID.test(a.customId)) throw new AiError("BAD_REPLY");
  return { requests: asks.map((a) => ({ custom_id: a.customId, params: jsonRequest(a.ask) })) };
}

async function call(url: string, connection: Connection, fetcher: typeof fetch, body?: unknown): Promise<Response> {
  if (!connection.key) throw new AiError("NO_KEY");
  try {
    return await fetcher(url, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "x-api-key": connection.key,
        "anthropic-version": API_VERSION,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new AiError(e instanceof Error && e.name === "TimeoutError" ? "TIMEOUT" : "NETWORK");
  }
}

async function json(res: Response): Promise<unknown> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    if (res.ok) throw new AiError("BAD_REPLY");
  }
  // A non-200 answer becomes its code, as for a single message.
  if (!res.ok) readReply(res.status, body);
  return body;
}

/** Sends a batch and returns its id. Throws AiError. */
export async function submitBatch(
  asks: readonly BatchAsk[],
  connection: Connection,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const body = (await json(
    await call(`${connection.base}/v1/messages/batches`, connection, fetcher, batchRequest(asks)),
  )) as { id?: unknown } | null;
  if (!isBatchId(body?.id)) throw new AiError("BAD_REPLY");
  return body.id;
}

/** One line of a batch's results, read. */
export function readResultLine(line: unknown): BatchResult | null {
  const l = line as { custom_id?: unknown; result?: { type?: unknown; message?: unknown } } | null;
  if (typeof l?.custom_id !== "string" || !l.result) return null;
  const customId = l.custom_id;
  if (l.result.type !== "succeeded") return { customId, error: String(l.result.type ?? "errored"), usage: null };
  const usage = readUsage(l.result.message);
  try {
    return { customId, answer: readReply(200, l.result.message), usage };
  } catch (e) {
    return { customId, error: e instanceof AiError ? e.code : "BAD_REPLY", usage };
  }
}

/**
 * A batch's results once it has ended, or null while it is still being worked on.
 * A request that errored, expired or was cancelled comes back as its error. Throws AiError.
 */
export async function batchResults(
  id: string,
  connection: Connection,
  fetcher: typeof fetch = fetch,
): Promise<BatchResult[] | null> {
  if (!isBatchId(id)) throw new AiError("BAD_REPLY");
  const base = `${connection.base}/v1/messages/batches/${id}`;
  const status = (await json(await call(base, connection, fetcher))) as { processing_status?: unknown } | null;
  if (status?.processing_status !== "ended") return null;
  const res = await call(`${base}/results`, connection, fetcher);
  if (!res.ok) await json(res);
  const text = await res.text().catch(() => {
    throw new AiError("BAD_REPLY");
  });
  return text.split("\n").flatMap((raw) => {
    if (!raw.trim()) return [];
    try {
      const r = readResultLine(JSON.parse(raw));
      return r ? [r] : [];
    } catch {
      return [];
    }
  });
}
