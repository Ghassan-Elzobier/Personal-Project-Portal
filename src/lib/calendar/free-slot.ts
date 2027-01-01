// Where a block of time could go next.
//
// The Life plan already moves a meal or a cook that clashes to the nearest free
// time (life/agenda.ts). A study block that was missed had no such help: the plan
// just broke, and re-planning meant finding a gap by eye on a narrow grid. This
// finds the next free time, so Today can offer it in one tap. A plan that says
// when to act is what gets acted on (Gollwitzer and Sheeran, 2006), and one missed
// day costs little if the block is put back before misses pile up (Lally et al.,
// 2010). Pure, so it is tested.

/** Whether two stretches of time, each from its start up to its end, share any of it. */
export const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

/** Time already spoken for, in minutes after midnight on its day. */
export type Taken = { date: string; start: number; end: number };

/** Times are offered on the quarter hour, as the Schedule's grid snaps them. */
const STEP = 15;
/** Where the Schedule starts a new block by default: tomorrow is offered from here, not from dawn. */
export const MORNING = 9 * 60;
/** A block never runs past the end of its day. */
const DAY_END = 24 * 60;
/**
 * Minutes kept clear before and after other plans when study is suggested. A plan
 * packed back to back leaves no room for an overrun, travel or a rest, so the first
 * thing that runs late pushes the study out: people plan as if nothing will get in
 * the way (Buehler, Griffin and Ross, 1994), and short breaks between back-to-back
 * meetings kept stress from building (Microsoft Human Factors Lab, 2021).
 */
export const BREAK = 15;

/**
 * The first quarter hour from `from` where `duration` minutes fit on `date`, keeping
 * `gap` minutes clear of each taken stretch on both sides. `from` itself is not
 * padded, so a block can still start right away when nothing is before it.
 */
function firstGap(taken: Taken[], date: string, from: number, duration: number, gap = 0): number | null {
  const busy = taken.filter((t) => t.date === date);
  for (let start = Math.ceil(from / STEP) * STEP; start + duration <= DAY_END; start += STEP)
    if (!busy.some((t) => overlaps(start, start + duration, t.start - gap, t.end + gap))) return start;
  return null;
}

/**
 * The next free time for a block of `duration` minutes: today from `now`, rounded
 * up to the quarter hour, and when today has no room, `tomorrow` from the morning.
 * It overlaps nothing in `taken` and keeps the block's whole length inside the day.
 * Pass no `tomorrow` when its blocks are not known. Null when there is no room.
 */
export function nextFreeSlot(
  taken: Taken[],
  today: string,
  now: number,
  duration: number,
  tomorrow: string | null = null,
): { date: string; start: number } | null {
  if (duration <= 0) return null;
  const sameDay = firstGap(taken, today, now, duration);
  if (sameDay !== null) return { date: today, start: sameDay };
  const nextDay = tomorrow === null ? null : firstGap(taken, tomorrow, MORNING, duration);
  return nextDay === null ? null : { date: tomorrow!, start: nextDay };
}

/** The latest a study block is offered to start: nothing is suggested for late at night. */
export const LATEST_START = 22 * 60;

/** A suggested time for study the week's target still needs. */
export type Offer = { date: string; start: number; duration: number };

/**
 * Times for the study hours the week is still short (`short` minutes), in blocks of
 * up to `block` minutes, at most one a day and at most `limit` in all, so the hours
 * are spread over the week rather than massed into one sitting (Cepeda et al., 2006).
 * Each is the first quarter-hour gap on its day that overlaps nothing in `taken`:
 * today from `now`, later days from the morning, and never starting after 22:00.
 * With a `gap`, each time also keeps that many minutes clear of every taken block.
 * With `from` (when the owner usually starts studying), each day is searched from
 * there first, today from the later of `now` and `from`, so the times keep to one
 * time of day, the cue a habit forms on (Gardner, Lally and Wardle, 2012). A day
 * with no room from `from` falls back to the usual search, so no offer is lost.
 * `days` are the week's days in order; days before `today` are skipped.
 */
export function placeShort(input: {
  taken: Taken[];
  days: string[];
  today: string;
  now: number;
  short: number;
  block?: number;
  limit?: number;
  gap?: number;
  /** Minutes after midnight when study usually starts (usualStart() in portal/study-week). */
  from?: number;
}): Offer[] {
  const { taken, days, today, now, block = 60, limit = 3, gap = 0, from } = input;
  const fit = (date: string, at: number, duration: number) => {
    const start = firstGap(taken, date, at, duration, gap);
    return start === null || start > LATEST_START ? null : start;
  };
  const offers: Offer[] = [];
  let left = input.short;
  for (const date of days) {
    if (left <= 0 || offers.length >= limit) break;
    if (date < today) continue;
    const duration = Math.min(block, Math.ceil(left / STEP) * STEP);
    const plain = date === today ? now : MORNING;
    const usual = from === undefined ? null : fit(date, date === today ? Math.max(now, from) : from, duration);
    const start = usual ?? fit(date, plain, duration);
    if (start === null) continue;
    offers.push({ date, start, duration });
    left -= duration;
  }
  return offers;
}
