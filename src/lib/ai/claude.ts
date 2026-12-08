import "server-only";
import { anthropicBase, anthropicKey } from "../config/env";
import { batchResults, submitBatch, type BatchAsk, type BatchResult } from "./batch";
import { askJson, askJsonUsage, type JsonAsk, type Usage } from "./messages";

// The portal's one door to the Claude API, for work it does on its own with no chat
// open (docs/FACTORY.md, "API credits"). Conversations about the owner's data go
// through the Claude connector instead. The key lives in Vercel only.

/** Whether the key is set, so a page can offer what needs Claude. */
export function claudeReady(): boolean {
  return anthropicKey() !== null;
}

/** Asks Claude once for JSON that matches the schema. Throws AiError. */
export function askClaude(ask: JsonAsk): Promise<unknown> {
  return askJson(ask, { key: anthropicKey(), base: anthropicBase() });
}

/** askClaude, with what the call used beside the answer. Throws AiError, carrying usage when billed. */
export function askClaudeUsage(ask: JsonAsk): Promise<{ answer: unknown; usage: Usage | null }> {
  return askJsonUsage(ask, { key: anthropicKey(), base: anthropicBase() });
}

/** Sends asks as one Message Batch, answered within a day at half price. Throws AiError. */
export function sendClaudeBatch(asks: readonly BatchAsk[]): Promise<string> {
  return submitBatch(asks, { key: anthropicKey(), base: anthropicBase() });
}

/** A batch's results once it has ended, else null. Throws AiError. */
export function claudeBatchResults(id: string): Promise<BatchResult[] | null> {
  return batchResults(id, { key: anthropicKey(), base: anthropicBase() });
}
