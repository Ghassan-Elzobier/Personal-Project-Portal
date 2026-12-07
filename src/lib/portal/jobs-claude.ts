import "server-only";
import { revalidatePath } from "next/cache";
import { timeZone } from "../config/env";
import { now } from "../dates/clock";
import { dateIn, isDay } from "../dates/week";
import { claudeApplications, claudeSetStep, type ClaudeRole, type ClaudeStep } from "../jobs/claude-store";
import { isLive, needsNextStep } from "../jobs/next-step";
import type { JobStage } from "../jobs/store";

// What Claude may do in the job hunt (issue #184): see where each application stands
// and give one a dated next step. The rest of the tracker is not reachable from the
// connector: see the note in supabase/migrations/20261207100000_job_claude_tools.sql.

const STAGES: JobStage[] = ["new", "saved", "applied", "interview", "offer", "rejected", "passed"];
/** The longest next action the tracker keeps. */
export const NEXT_ACTION_MAX = 300;

export type Applications = { today: string; live: ClaudeRole[]; needsNextStep: ClaudeRole[] } | { error: string };

const today = () => dateIn(now(), timeZone());
const message = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** The roles in progress, and those of them with no dated next step. */
export async function applications(): Promise<Applications> {
  try {
    const live = (await claudeApplications()).filter(isLive);
    return { today: today(), live, needsNextStep: needsNextStep(live) };
  } catch (err) {
    return { error: message(err, "Could not read the applications.") };
  }
}

/** Sets a role's next action and its day, and its stage if given, as the role pane does. */
export async function setNextStep(
  gid: string,
  step: { next_action: string; next_action_on: string | null; stage?: string },
): Promise<{ step: ClaudeStep } | { error: string }> {
  if (!/^\d{1,18}$/.test(gid)) return { error: "That is not a role." };
  if (step.stage !== undefined && !STAGES.includes(step.stage as JobStage)) return { error: "That is not a stage." };
  if (step.next_action_on !== null && !isDay(step.next_action_on)) return { error: "Pick a valid date." };
  if (step.next_action.trim().length > NEXT_ACTION_MAX)
    return { error: `Keep the next action under ${NEXT_ACTION_MAX} characters.` };
  try {
    const saved = await claudeSetStep(gid, { ...step, stage: step.stage as JobStage | undefined }, today());
    revalidatePath("/jobs");
    revalidatePath("/");
    return { step: saved };
  } catch (err) {
    return { error: message(err, "Could not save that.") };
  }
}
