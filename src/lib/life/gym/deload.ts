// A lighter week: when to offer one, and what it does to the plan.
//
// Progression only ever pushes forward, so a run of stalled lifts or hard sessions
// changed nothing. Trained lifters take a lighter week about every five to six
// weeks, mostly by cutting the sets and leaving more reps in reserve while keeping
// the same sessions; the usual triggers are feeling beaten up and performance
// stalling (Rogerson et al., Sports Medicine - Open 2024). A deload is reduced
// training, not time off (Bell et al. 2023), and a week of no lifting slightly
// blunted lower-body strength (Coleman et al., PeerJ 2024). So the lighter week
// keeps every session and exercise, halves the sets, adds no weight and keeps one
// more rep in reserve.
//
// It is offered only on a real signal, after at least four weeks of training since
// the last lighter week or break: the last two finished sessions both felt hard
// (2 stars or fewer), or two or more main lifts made no progress in each of their
// last two sessions. The week after, progression picks up from the last normal
// session, so the lighter sets hold nothing back. Pure, so it is tested.

import { EXERCISE_MAP, PROGRAM, resolve, type Prescription } from "./program.ts";
import { e1rmSeries, target, type SessionLog, type SetLog, type Target } from "./progress.ts";

/** Training this long since the last lighter week or break before one is offered. */
export const LIGHTER_AFTER_DAYS = 28;
/** A gap this long or longer between finished sessions is a break, which already rested you. */
export const BREAK_DAYS = 7;
/** A session rated this or lower felt hard. */
export const HARD_FEEL = 2;

export const LIGHTER_WHY = "Lighter week: half the sets, same weight, one more rep in the tank.";

const DAY_MS = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const daysBetween = (from: string, to: string) => Math.round((toMs(to) - toMs(from)) / DAY_MS);
const plusDays = (d: string, n: number) => new Date(toMs(d) + n * DAY_MS).toISOString().slice(0, 10);

/** Whether `day` falls in the lighter week starting on Monday `lighterWeek`. */
export function inLighterWeek(day: string, lighterWeek: string | null): boolean {
  return lighterWeek !== null && day >= lighterWeek && day < plusDays(lighterWeek, 7);
}

/**
 * The main lifts: the first move of every block that is not optional, with the
 * kit the gym lacks swapped out, as long as it is one that takes added weight.
 */
export function mainLifts(missing: string[] = []): string[] {
  const keys = PROGRAM.workouts.flatMap((w) =>
    w.blocks.filter((b) => !b.optional && b.items[0]).map((b) => resolve(b.items[0].exercise, missing)?.key),
  );
  return [
    ...new Set(
      keys.filter((k): k is string => {
        const ex = k ? EXERCISE_MAP.get(k) : undefined;
        return Boolean(ex && ex.step > 0 && ex.load !== "time" && ex.load !== "distance" && ex.load !== "ball");
      }),
    ),
  ];
}

/** True when each of the lift's last two sessions was no better than the one before, on the estimated max. */
function stalled(sets: SetLog[], exercise: string): boolean {
  const series = e1rmSeries(sets, exercise);
  if (series.length < 3) return false;
  const [a, b, c] = series.slice(-3).map((p) => p.e1rm);
  return b <= a && c <= b;
}

/**
 * Why a lighter week is due today, or null when it is not. `lighterWeek` is the
 * Monday of the last one taken; sessions and sets from today on are ignored.
 */
export function lighterWeekDue(
  sessions: SessionLog[],
  sets: SetLog[],
  today: string,
  lighterWeek: string | null = null,
  missing: string[] = [],
): string | null {
  if (lighterWeek !== null && lighterWeek >= plusDays(today, -6)) return null;
  const done = sessions.filter((s) => s.finished && s.day < today).sort((a, b) => a.day.localeCompare(b.day));
  if (!done.length) return null;
  // The training run so far starts after the last break, or after the last lighter week.
  if (daysBetween(done[done.length - 1].day, today) >= BREAK_DAYS) return null;
  let start = done[0].day;
  for (let i = 1; i < done.length; i++) {
    if (daysBetween(done[i - 1].day, done[i].day) >= BREAK_DAYS) start = done[i].day;
  }
  if (lighterWeek !== null) {
    const after = done.find((s) => s.day >= plusDays(lighterWeek, 7));
    if (!after) return null;
    if (after.day > start) start = after.day;
  }
  if (daysBetween(start, today) < LIGHTER_AFTER_DAYS) return null;

  const [prev, last] = done.slice(-2);
  if (prev && last && prev.day >= start && [prev, last].every((s) => s.feel !== null && s.feel <= HARD_FEEL))
    return "Your last two sessions felt hard.";

  const counted = sets.filter((s) => s.day >= start && s.day < today && !inLighterWeek(s.day, lighterWeek));
  const held = mainLifts(missing).filter((ex) => stalled(counted, ex));
  if (held.length >= 2) {
    const n = held.length === 2 ? "Two" : held.length === 3 ? "Three" : String(held.length);
    return `${n} main lifts have held for two sessions running.`;
  }
  return null;
}

/** The sets progression reads: a past lighter week's are left out, so they hold no lift back. */
export function progressionSets(sets: SetLog[], lighterWeek: string | null, today: string): SetLog[] {
  if (lighterWeek === null || inLighterWeek(today, lighterWeek)) return sets;
  return sets.filter((s) => !inLighterWeek(s.day, lighterWeek));
}

/**
 * What to lift, lighter week or not. In the lighter week: half the sets rounded
 * up, no weight added (help never taken away), and one more rep in reserve.
 */
export function planTarget(
  p: Prescription,
  history: SetLog[],
  returning: boolean,
  today: string,
  lighterWeek: string | null,
): Target {
  const sets = progressionSets(history, lighterWeek, today);
  const t = target(p, sets, returning, today);
  if (!inLighterWeek(today, lighterWeek)) return t;
  const n = Math.ceil(p.sets / 2);
  let planned = t.sets.slice(0, n);
  if (t.change === "up") {
    // The heaviest set of the last session caps every set: same weight, never more.
    const last = sets
      .filter((s) => s.exercise === p.exercise && s.reps !== null && s.day < today)
      .reduce<string | null>((d, s) => (d === null || s.day > d ? s.day : d), null);
    const lastSets = sets.filter((s) => s.exercise === p.exercise && s.day === last && s.reps !== null);
    const top = Math.max(...lastSets.map((s) => s.kg ?? 0));
    const ex = EXERCISE_MAP.get(p.exercise);
    const step = ex?.step ?? 0;
    planned = planned.map((s, i) => {
      if (s.kg === null) return s;
      if (p.scheme === "top-backoff" && i > 0) {
        const back = step > 0 ? Math.floor((top * 0.9) / step) * step : top * 0.9;
        return { ...s, kg: Math.min(s.kg, back) };
      }
      return { ...s, kg: Math.min(s.kg, top) };
    });
  }
  return {
    sets: planned,
    change: t.change === "up" ? "same" : t.change,
    why: LIGHTER_WHY,
    rir: t.rir + 1,
  };
}
