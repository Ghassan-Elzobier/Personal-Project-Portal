// The weight a set in today's session suggests, worked out from the sets already
// ticked, so a bad day (or a good one) carries into the next set rather than the
// next session. Pure, so it is tested.
//
// The weight starts from what you actually lifted: the set before it, or for the
// back-offs after a top set, 90% of the top set you logged, rounded down to the
// step. Then the reps left in the tank on that set steer it, as reps-in-reserve
// loading does (Helms et al. 2016, 2018): each rep in reserve fewer than planned,
// and each rep short of the range, takes 4% off, rounded down to the step and never
// more than 10% in all. Two or more left beyond the plan adds one step, never more.
// On an assisted machine (help logged as minus kg) and on a belt, it is one step of
// help or weight instead of a percentage. A set rated as planned, a set with no
// rating, and power, timed or bodyweight-only moves change nothing.

/** What the plan asks of an exercise today. The page's exercise view fits it. */
export type SetPlan = {
  scheme: string;
  /** The smallest weight change; 0 when there is nothing to add. */
  step: number;
  /** Reps to leave in the tank on each set. */
  rir: number;
  range: [number, number];
  weighted: boolean;
  /** Bodyweight moves: the weight is on a belt, or minus for machine help. */
  added: boolean;
  /** The lightest weight a set may log: below zero only for machine help. */
  lowest: number;
  target: { kg: number | null; reps: number }[];
};

/** A set ticked today. */
export type LoggedSet = { kg: number | null; reps: number; rir: number | null };

/** Each cut point takes this much off, up to the cap. */
const PER_POINT = 0.04;
const MOST_OFF = 0.1;

const floorTo = (kg: number, step: number) => Math.floor(kg / step + 1e-9) * step;
const tidy = (kg: number) => Math.round(kg * 100) / 100;

/**
 * The weight to suggest for a set, and why it differs from what came before, when
 * it does. `logged` holds today's ticked sets of this exercise by set number.
 */
export function nextKg(
  plan: SetPlan,
  position: number,
  logged: ReadonlyMap<number, LoggedSet>,
): { kg: number | null; why: string | null } {
  let before = 0;
  for (let p = position - 1; p >= 1; p--)
    if (logged.has(p)) {
      before = p;
      break;
    }
  const prev = before ? logged.get(before) : undefined;
  if (!prev || prev.kg == null) return { kg: unrated(plan, position, logged), why: null };

  const topBackoff = plan.scheme === "top-backoff";
  const base = topBackoff && before === 1 && plan.step > 0 ? floorTo(prev.kg * 0.9, plan.step) : prev.kg;
  const same = { kg: base, why: null };
  if (!plan.weighted || plan.step <= 0 || prev.rir == null) return same;
  if (plan.scheme === "power" || plan.scheme === "timed") return same;
  if (base === 0 || (base < 0 && !plan.added)) return same;

  // A back-off's own target is its bottom; the top set and straight sets use the range.
  const bottom = topBackoff && before > 1 ? (plan.target[before - 1]?.reps ?? plan.range[0]) : plan.range[0];
  const missed = Math.max(0, bottom - prev.reps);
  const points = Math.max(0, plan.rir - prev.rir) + missed;
  const help = plan.added && base < 0;
  let kg = base;
  if (points > 0) {
    if (help) kg = Math.max(plan.lowest, base - plan.step);
    else if (plan.added) kg = Math.max(0, base - plan.step);
    else
      kg = Math.max(Math.min(base, plan.step), floorTo(base * (1 - Math.min(MOST_OFF, PER_POINT * points)), plan.step));
  } else if (prev.rir >= plan.rir + 2) {
    kg = help ? Math.min(0, base + plan.step) : base + plan.step;
  }
  kg = tidy(kg);
  const change = tidy(Math.abs(kg - base));
  if (change === 0) return same;
  if (kg < base) return { kg, why: `Harder than planned: ${help ? `${change} kg more help` : `${change} kg off`}` };
  return { kg, why: `Easier than planned: ${help ? `${change} kg less help` : `+${change} kg`}` };
}

/**
 * With no weight logged before it: the plan's weight, or else the last weight
 * logged today, 90% of it (rounded down) for the back-offs after a top set.
 */
function unrated(plan: SetPlan, position: number, logged: ReadonlyMap<number, LoggedSet>): number | null {
  const planned = plan.target[position - 1]?.kg;
  if (planned != null) return planned;
  for (let p = position - 1; p >= 1; p--) {
    const prev = logged.get(p)?.kg;
    if (prev == null) continue;
    if (plan.scheme === "top-backoff" && p === 1) return plan.step ? floorTo(prev * 0.9, plan.step) : prev;
    return prev;
  }
  return null;
}
