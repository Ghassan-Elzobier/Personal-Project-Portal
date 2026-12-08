import { test } from "node:test";
import assert from "node:assert/strict";
import { AiError, type JsonAsk } from "./messages.ts";
import { batchRequest, batchResults, isBatchId, readResultLine, submitBatch } from "./batch.ts";

// A fake Batches API; made-up asks and answers only.
const ask: JsonAsk = {
  model: "claude-sonnet-5-5",
  system: "Answer as JSON.",
  user: "A made-up question.",
  schema: { type: "object", properties: {}, additionalProperties: false },
  maxTokens: 500,
  effort: "low",
};
const connection = { key: "made-up-key", base: "https://api.example.test" };

type Call = { url: string; method: string; body: unknown };
function fake(answers: Record<string, () => Response>) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null });
    const answer = answers[url];
    if (!answer) return new Response("{}", { status: 404 });
    return answer();
  }) as typeof fetch;
  return { calls, fetcher };
}
const ok = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 });

test("a batch sends each ask as its own Messages request, with no tools", async () => {
  const { calls, fetcher } = fake({ "https://api.example.test/v1/messages/batches": ok({ id: "msgbatch_abc1" }) });
  const id = await submitBatch([{ customId: "memory", ask }], connection, fetcher);
  assert.equal(id, "msgbatch_abc1");
  const body = calls[0].body as { requests: { custom_id: string; params: Record<string, unknown> }[] };
  assert.equal(calls[0].method, "POST");
  assert.equal(body.requests[0].custom_id, "memory");
  assert.equal(body.requests[0].params.model, "claude-sonnet-5-5");
  assert.equal("tools" in body.requests[0].params, false);
});

test("a reply without a batch id, or a refusal, is a code", async () => {
  const bad = fake({ "https://api.example.test/v1/messages/batches": ok({ id: "https://elsewhere.test" }) });
  await assert.rejects(submitBatch([{ customId: "memory", ask }], connection, bad.fetcher), /AI:BAD_REPLY/);
  const busy = fake({
    "https://api.example.test/v1/messages/batches": () => new Response("{}", { status: 429 }),
  });
  await assert.rejects(submitBatch([{ customId: "memory", ask }], connection, busy.fetcher), /AI:RATE_LIMITED/);
  await assert.rejects(submitBatch([{ customId: "memory", ask }], { ...connection, key: null }), /AI:NO_KEY/);
  assert.throws(() => batchRequest([{ customId: "has spaces", ask }]), AiError);
});

test("a batch still running has no results yet", async () => {
  const { fetcher } = fake({
    "https://api.example.test/v1/messages/batches/msgbatch_abc1": ok({ processing_status: "in_progress" }),
  });
  assert.equal(await batchResults("msgbatch_abc1", connection, fetcher), null);
});

test("an ended batch gives each request's JSON and usage, and its errors as codes", async () => {
  const message = (text: string, stop = "end_turn") => ({
    stop_reason: stop,
    content: [{ type: "text", text }],
    usage: { input_tokens: 900, output_tokens: 120 },
  });
  const lines = [
    { custom_id: "memory", result: { type: "succeeded", message: message('{"memory": []}') } },
    { custom_id: "idea", result: { type: "expired" } },
    { custom_id: "other", result: { type: "succeeded", message: message("{", "max_tokens") } },
  ]
    .map((l) => JSON.stringify(l))
    .join("\n");
  const { calls, fetcher } = fake({
    "https://api.example.test/v1/messages/batches/msgbatch_abc1": ok({
      processing_status: "ended",
      results_url: "https://elsewhere.test/steal",
    }),
    "https://api.example.test/v1/messages/batches/msgbatch_abc1/results": () =>
      new Response(`${lines}\n`, { status: 200 }),
  });
  const results = await batchResults("msgbatch_abc1", connection, fetcher);
  assert.deepEqual(results, [
    { customId: "memory", answer: { memory: [] }, usage: { input: 900, output: 120, cacheWrite: 0, cacheRead: 0 } },
    { customId: "idea", error: "expired", usage: null },
    { customId: "other", error: "CUT_OFF", usage: { input: 900, output: 120, cacheWrite: 0, cacheRead: 0 } },
  ]);
  assert.ok(
    calls.every((c) => c.url.startsWith("https://api.example.test/")),
    "results are read from the API's own address, never the reply's",
  );
});

test("only a batch id is looked up", async () => {
  assert.equal(isBatchId("msgbatch_abc1"), true);
  assert.equal(isBatchId("../../v1/models"), false);
  await assert.rejects(batchResults("../x", connection), /AI:BAD_REPLY/);
  assert.equal(readResultLine({ result: { type: "succeeded" } }), null);
});
