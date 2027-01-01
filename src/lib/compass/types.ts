// Compass's shapes: today's snapshot the signals read, a signal, and the candidate
// card one proposes, shaped like a row of portal.compass_cards so a later step can
// store it as it is. Compass suggests and the owner acts (.claude/rules/compass.md):
// a card's action is one from CARD_ACTIONS, run by the owner's tap through the
// existing server action, never by Compass code.

import type { FoodRules } from "../life/allergens.ts";
import type { Leftover } from "../life/leftovers.ts";
import type { Recipe } from "../life/recipes.ts";
import type { SessionLog as GymSession, SetLog } from "../life/gym/progress.ts";
import type { BudgetData, BudgetView } from "../money/budget.ts";
import type { Forecast } from "../money/forecast.ts";
import type { Alert } from "../money/state.ts";
import type { AttentionInput } from "../portal/attention.ts";
import type { Kept } from "../portal/day.ts";
import type { Block } from "../portal/schedule.ts";

/**
 * What a tap on a card runs. Each is an existing server action or plain navigation:
 * - open: go to `args.href`, a page in the portal. Reads nothing, writes nothing.
 * - schedule.move-block: `moveBlock` in src/app/schedule/actions.ts, with the Move Today offers.
 * - gym.lighter-week: `setLighterWeek(args.day)` in src/app/life/actions.ts.
 */
export const CARD_ACTIONS = ["open", "schedule.move-block", "gym.lighter-week"] as const;
export type CardAction = (typeof CARD_ACTIONS)[number];

/** portal.compass_cards.kind */
export type CardKind = "notify" | "question" | "review";
/** The side of the portal a card belongs to. */
export type Space = "work" | "life";

/**
 * Today, as the signals see it. Every part may be missing (its read failed or is not
 * set up); a signal with nothing to read stays quiet. Loaders fill it from the same
 * reads Today makes, so Compass and Today agree.
 */
export type Snapshot = {
  /** Today in the portal's time zone, from src/lib/dates/clock.ts. */
  today: string;
  /** Minutes after midnight now, in the portal's time zone. */
  now: number;
  /** The parts of Today's Needs attention input Compass reads. */
  attention: Pick<AttentionInput, "blocked" | "reviewsDue" | "jobs"> | null;
  /** What Money's prompts read. Read-only: Compass offers a look, never a change. */
  money: { data: BudgetData; view: BudgetView; forecast: Forecast | null; alerts: Alert[] } | null;
  /** The Schedule's blocks around today and this week's session logs, as Today reads them. */
  study: { blocks: Block[]; kept: Kept } | null;
  /** The gym log and settings the lighter-week check reads. */
  gym: { sessions: GymSession[]; sets: SetLog[]; lighterWeek: string | null; missing: string[] } | null;
  /** Cooked batches in the kitchen, as `asLeftover` makes them. */
  leftovers: Leftover[] | null;
  /**
   * The owner's food rules (the profile's `food`, as `parseRules` reads them) and the
   * recipes a batch can be cooked from (RECIPES), so a meal card is checked against
   * the rules before it is shown. Missing when the profile can't be read.
   */
  food: { rules: FoodRules; recipes: readonly Recipe[] } | null;
  /**
   * Renderer results the owner recorded (the study snapshot's benchmarks), each with
   * the plan unit of the task it was recorded on, when that task is open. Only what a
   * result is, never its value: a study card asks for a prediction before the numbers.
   */
  lab: LabResult[] | null;
  /**
   * The day's protein target and what was logged on each of the days before today
   * (days with no meal logged are left out), for the owner's watches. Missing when
   * Life can't be read.
   */
  nutrition?: { target: number | null; days: { day: string; protein: number }[] } | null;
};

/** A recorded renderer result, as the lab signal reads it. */
export type LabResult = {
  gid: string;
  metric: string;
  gpu: string;
  /** The day it was recorded, in the portal's time zone. */
  on: string;
  taskGid: string | null;
  /** The plan unit of its task (`r-…`), or null when the task is not open or has none. */
  ref: string | null;
};

/** What a signal proposes: the card's own words and facts. */
export type Proposal = {
  text: string;
  why: string;
  /** How sure the code is that this is worth the owner's attention, 0 to 1. */
  confidence: number;
  /** The ids of the rows the card rests on. */
  evidenceIds: string[];
  actionArgs: Record<string, unknown>;
  /** The first day the card no longer shows. */
  expiresAt: string;
  /** What makes this card this card, beside its signal: the same subject twice is one card. */
  subject: string;
};

export type Signal = {
  /** Stable kebab-case id: cooldowns, feedback and R&D's counts key on it. Never renamed. */
  id: string;
  space: Space;
  kind: CardKind;
  /** Days after a card from this signal before it may speak again. */
  cooldownDays: number;
  action: CardAction;
  /**
   * The snapshot parts `propose` needs. A card from a signal that lists them may be
   * settled (settleable in collect.ts) when the signal, asked again with all of them
   * read, no longer proposes it. Without them its cards are never settled: a part
   * missing because its read failed must not close a card.
   */
  reads?: readonly (keyof Snapshot)[];
  /** At most one card from today's snapshot. Pure: no clock, no reads. */
  propose: (s: Snapshot) => Proposal | null;
};

/** A card ready to store: the columns of portal.compass_cards a run fills. */
export type CandidateCard = {
  signalId: string;
  kind: CardKind;
  space: Space;
  text: string;
  why: string;
  confidence: number;
  evidenceIds: string[];
  actionOp: CardAction;
  actionArgs: Record<string, unknown>;
  expiresAt: string;
  dedupe: string;
};

/** A card already stored, open or answered, as the run needs to know it. */
export type KnownCard = {
  signalId: string;
  dedupe: string;
  /** The day it was made, in the portal's time zone. */
  createdOn: string;
  /** Still listed: not acted on, dismissed, snoozed, settled or expired. */
  open: boolean;
};
