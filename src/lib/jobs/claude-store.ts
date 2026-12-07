import "server-only";
import { rpcAsCaller } from "../supabase/caller";
import { AsanaError } from "../tasks/model";
import type { JobStage } from "./store";

// The two job RPCs Claude may call (supabase/migrations/20261207100000_job_claude_tools.sql).
// Every other job RPC is the signed-in session's alone (store.ts); these two let a
// connector call prove itself with its token, and they never return an advert.

const READABLE = new Set(["42501", "P0002", "22023"]);

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpcAsCaller(name, args);
  if (error) {
    if (!READABLE.has(error.code)) console.error(name, error.code, error.message);
    throw new AsanaError(
      READABLE.has(error.code)
        ? error.message
        : error.code === "23514" || error.code === "22P02" || error.code === "22007"
          ? "Those values are not valid."
          : "The job database did not answer. Try again in a minute.",
      500,
    );
  }
  return data as T;
}

/** A tracked role as Claude sees it: its tracking, and nothing from the advert but the cut title and employer. */
export type ClaudeRole = {
  gid: string;
  title: string;
  company: string;
  stage: JobStage;
  next_action: string;
  next_action_on: string | null;
  applied_on: string | null;
  closed_at: string | null;
  closes_on: string | null;
};

export type ClaudeStep = {
  gid: string;
  title: string;
  stage_before: JobStage;
  stage: JobStage;
  next_action: string;
  next_action_on: string | null;
};

export const claudeApplications = () => rpc<ClaudeRole[]>("claude_job_applications", {});

export const claudeSetStep = (
  gid: string,
  step: { next_action: string; next_action_on: string | null; stage?: JobStage },
  today: string,
) =>
  rpc<ClaudeStep>("claude_set_job_step", {
    p_posting: gid,
    p_next_action: step.next_action,
    p_next_action_on: step.next_action_on,
    p_stage: step.stage ?? null,
    p_today: today,
  });
