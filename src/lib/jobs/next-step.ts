// Which roles are in progress, and which of those have no plan.
//
// A role only reaches Today when it has both a next action and a date. One that
// was moved to Applied or Interviewing without them dropped out of sight: Today
// said nothing and the hub said "Nothing due". That is where a search slips, so
// the portal notices it. Planning and monitoring the search, not its volume, is
// what predicts a good job (van Hooft et al., Journal of Applied Psychology, 2021),
// and a dated next step is the cue that gets an intention acted on (Gollwitzer and
// Sheeran, 2006). Pure, so it is tested.

import { addDays, shortDate } from "../dates/week.ts";

type Tracked = {
  stage: string;
  closed_at: string | null;
  next_action: string;
  next_action_on: string | null;
};

/** The stages of a role in progress, furthest along first. */
export const LIVE_STAGES = ["offer", "interview", "applied", "saved"];

/**
 * In progress: applied for or beyond, or saved while its advert is still listed.
 * A saved role whose advert has gone is over; an application outlives its advert.
 */
export function isLive(role: Pick<Tracked, "stage" | "closed_at">): boolean {
  return LIVE_STAGES.includes(role.stage) && !(role.stage === "saved" && role.closed_at !== null);
}

/**
 * The roles in progress that nothing will bring back to mind: no next action, or
 * no date for it. Furthest along first, since those cost most to let slip.
 */
export function needsNextStep<T extends Tracked>(roles: T[]): T[] {
  return roles
    .filter((r) => isLive(r) && (r.next_action.trim() === "" || !r.next_action_on))
    .sort((a, b) => LIVE_STAGES.indexOf(a.stage) - LIVE_STAGES.indexOf(b.stage));
}

/**
 * The first step for a role whose advert says when it closes: apply, by the day
 * before, so a wanted role never closes unseen. Earlier is better (most applications
 * arrive in a posting's first days; see issue #127), and the owner can move it.
 * None once the closing day has passed.
 */
export function applyBy(closesOn: string, today: string): { next_action: string; next_action_on: string } | null {
  if (closesOn < today) return null;
  const before = addDays(closesOn, -1);
  return { next_action: `Apply, closes ${shortDate(closesOn)}`, next_action_on: before < today ? today : before };
}

/**
 * How many days out each stage's usual step falls. Named here so they are easy to tune:
 * apply soon (most applications arrive in a posting's first days), follow up after about
 * a week and a half of silence, prepare the day before, and answer an offer promptly.
 */
export const STEP_DAYS = { saved: 3, applied: 10, interview: 1, offer: 2 } as const;

/** The longest next action the tracker keeps. */
const MAX_ACTION = 300;

/** How a role is matched to its employer's contact: the name lowercased and trimmed, as load.ts groups roles. */
export const employerKey = (company: string) => company.toLowerCase().trim();

/** The step that asks a contact for a referral, so the pane can tell once it has been taken. */
const REFERRAL = "about a referral";
export const askedForReferral = (action: string) => action.toLowerCase().includes(REFERRAL);

/**
 * The step a role in progress usually takes next, dated, for the owner to accept in one
 * tap; never filled in by itself. An interview names up to three must-haves the owner can
 * show evidence for (`Fit.showing`), so "what to show" reaches the plan. A saved role at
 * an employer where the owner knows someone asks them first: a referral makes a hire more
 * likely (Burks et al., QJE 2015). None for a role not started or over.
 */
export function suggestedStep(
  stage: string,
  today: string,
  showing: string[] = [],
  contact?: string | null,
): { next_action: string; next_action_on: string } | null {
  const step = (text: string, days: number) => ({
    next_action: text.length >= MAX_ACTION ? `${text.slice(0, MAX_ACTION - 2)}…` : text,
    next_action_on: addDays(today, days),
  });
  switch (stage) {
    case "saved":
      return step(contact?.trim() ? `Ask ${contact.trim()} ${REFERRAL}` : "Apply", STEP_DAYS.saved);
    case "applied":
      return step("Follow up if no reply", STEP_DAYS.applied);
    case "interview": {
      const names = showing.slice(0, 3);
      const joined = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
      return step(joined ? `Prepare to show ${joined}` : "Prepare for the interview", STEP_DAYS.interview);
    }
    case "offer":
      return step("Reply to the offer", STEP_DAYS.offer);
    default:
      return null;
  }
}

/** How many days ahead a closing role counts as closing soon. */
export const CLOSING_SOON_DAYS = 7;

type Closing = {
  stage: string;
  interest: number | null;
  closed_at: string | null;
  details: { closesOn?: string };
};

/**
 * The roles the owner wants and hasn't applied for that close within `days`: saved, or
 * new and marked Want (interest 2) or above, still listed, closing today or later.
 * Soonest first, so the one about to go is on top.
 */
export function closingSoon<T extends Closing>(roles: T[], today: string, days = CLOSING_SOON_DAYS): T[] {
  const last = addDays(today, days);
  return roles
    .filter((r) => {
      const on = r.details.closesOn;
      const wanted = r.stage === "saved" || (r.stage === "new" && (r.interest ?? 0) >= 2);
      return wanted && r.closed_at === null && !!on && on >= today && on <= last;
    })
    .sort((a, b) => a.details.closesOn!.localeCompare(b.details.closesOn!));
}

/** "Closes 30 Nov", and whether that is within the week, for a role still open; null once the day has passed. */
export function closesLabel(closesOn: string | undefined, today: string): { text: string; soon: boolean } | null {
  if (!closesOn || closesOn < today) return null;
  return { text: `Closes ${shortDate(closesOn)}`, soon: closesOn <= addDays(today, CLOSING_SOON_DAYS) };
}

/** "Posted today", "Posted yesterday", "Posted 3 days ago", from the date the feed gave. */
export function postedLabel(postedOn: string | null, today: string): string | null {
  if (!postedOn || postedOn > today) return null;
  const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${postedOn}T12:00:00Z`)) / 86_400_000);
  return days === 0 ? "Posted today" : days === 1 ? "Posted yesterday" : `Posted ${days} days ago`;
}

type Triage = { gid: string; fresh: boolean; visible: boolean };

/**
 * The next role still new to you after the one open, for sorting a batch without going
 * back to the list: the roles the hub counts as new (fresh and visible), in the board's
 * order (closest first), wrapping round to the first. `left` is how many new roles there
 * are besides the open one, so it matches the hub's count once the open one is marked.
 * Null when no other role is new.
 */
export function nextFresh<T extends Triage>(roles: T[], currentGid: string): { role: T; left: number } | null {
  const at = roles.findIndex((r) => r.gid === currentGid);
  const ordered = at < 0 ? roles : [...roles.slice(at + 1), ...roles.slice(0, at)];
  const others = ordered.filter((r) => r.fresh && r.visible && r.gid !== currentGid);
  return others.length ? { role: others[0], left: others.length } : null;
}
