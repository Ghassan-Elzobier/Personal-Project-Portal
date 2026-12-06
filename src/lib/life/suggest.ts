// The menu: recipes ranked for you this week, and a week filled from them in
// one tap, the way a recipe box pre-picks your meals.
//
// Only recipes your rules allow, your kit can cook and your spice limit suits
// are on it. They rank by what you rated, your favourites and cuisines, food in
// the kitchen they would use up, and how long since you last had them: for a
// planned week's mains, how much of each the weeks before had you eat
// (variety.ts). A week mixes at most one recipe from outside your usual
// ("explore") with crowd pleasers, and spreads cuisines and meats. Every rank
// says why. Pure, so it is tested.

import { addDays } from "../dates/week.ts";
import { INGREDIENTS } from "./ingredients.ts";
import { verdict } from "./nutrition.ts";
import type { CookSession, LifeProfile } from "./profile.ts";
import { mainProtein, recipe, RECIPES, type Recipe } from "./recipes.ts";
import { firstShopFirst, lastFeedsUntil, type Cook, type Trip, type WeekMode, type WeekPlan } from "./planner.ts";
import { planCombo, type ComboSession, type Kitchen } from "./combo.ts";
import { isFrozen, packsOf, type StockRow } from "./shopping.ts";
import { tiredOf, type Variety } from "./variety.ts";

export type Rating = { recipe: string; stars: number };
/** When each recipe was last eaten or cooked. */
export type LastHad = Record<string, string>;

export type Ranked = { recipe: Recipe; score: number; reasons: string[] };

/**
 * The food a week's menu tries to use up, for the "uses the X you have" bonus: spare
 * meat and fish, and any part-pack in the freezer whatever its aisle (frozen bread,
 * milk or herbs are as free as frozen mince). `stock` is what the week finds still good.
 */
export function spareToUse(stock: StockRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of stock) {
    const ing = INGREDIENTS.get(row.item);
    if (!ing || ing.staple || row.qty <= 0) continue;
    const frozen = packsOf(row)
      .filter((p) => isFrozen(row.item, p))
      .reduce((t, p) => t + p.qty, 0);
    if (ing.aisle === "Meat & fish") out[row.item] = row.qty;
    else if (frozen > 0) out[row.item] = frozen;
  }
  return out;
}

/** Recipes this profile can cook and eat, for a meal type. */
export function eligible(profile: LifeProfile, meal: Recipe["meal"]): Recipe[] {
  return RECIPES.filter((r) => {
    if (r.meal !== meal) return false;
    if (profile.hidden.includes(r.key)) return false;
    if (r.spice > profile.spiceMax) return false;
    if (r.kit.some((k) => !profile.kit.includes(k))) return false;
    const v = verdict(r, profile.food);
    return v.ok && v.disliked.length === 0;
  });
}

/**
 * With `variety`, a main loses points for how much of it the weeks before had you eat
 * (`tiredOf`), in place of the fortnight after the day it was last logged. `spare` is
 * the food to use up (`spareToUse`): a recipe using any of it earns the bonus.
 */
export function rank(
  profile: LifeProfile,
  meal: Recipe["meal"],
  ratings: Rating[],
  lastHad: LastHad,
  spare: Record<string, number>,
  today: string,
  variety?: Variety,
): Ranked[] {
  const stars = new Map(ratings.map((r) => [r.recipe, r.stars]));
  return eligible(profile, meal)
    .map((r) => {
      let score = 0;
      const reasons: string[] = [];
      const s = stars.get(r.key);
      if (s !== undefined) {
        score += (s - 3) * 2;
        if (s >= 4) reasons.push(`You rated it ${s} of 5`);
        if (s <= 2) reasons.push(`You rated it ${s} of 5`);
      }
      if (profile.favourites.includes(r.key)) {
        score += 3;
        reasons.push("A favourite");
      }
      if (profile.cuisines.includes(r.cuisine as never)) {
        score += 2;
      }
      if (r.tags.includes("classic")) score += 1;
      if (r.tags.includes("explore") && s === undefined) {
        score += 0.5;
        reasons.push("New: one step further");
      }
      if (profile.routine.lunchAtWork && r.tags.includes("lunchbox")) score += 1;
      const used = r.lines.filter((l) => (spare[l.item] ?? 0) > 0);
      if (used.length) {
        score += 2;
        reasons.push(`Uses the ${INGREDIENTS.get(used[0].item)!.name.toLowerCase()} you have`);
      }
      const tired = meal === "main" && variety ? tiredOf(variety, r) : null;
      if (tired !== null) score -= tired;
      const logged = lastHad[r.key];
      const placed = variety?.last[r.key];
      const last = logged && placed ? (logged > placed ? logged : placed) : (logged ?? placed);
      if (last) {
        const ago = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / 86_400_000);
        if (tired === null && ago < 7) score -= 4;
        else if (tired === null && ago < 14) score -= 2;
        else if (ago > 28 && (s ?? 3) >= 4) {
          score += 1;
          reasons.push("Not had it in a month");
        }
      }
      return { recipe: r, score, reasons };
    })
    .sort((a, b) => b.score - a.score || a.recipe.name.localeCompare(b.recipe.name));
}

/**
 * Picks n recipes from a ranking, spreading cuisines and meats, with at most one to
 * explore. `prior` are picks already made for the week, so the spread counts them too.
 */
export function pickSpread(ranked: Ranked[], n: number, avoid: string[] = [], prior: Recipe[] = []): Recipe[] {
  const chosen: Recipe[] = [...prior];
  const pool = ranked.filter((r) => !avoid.includes(r.recipe.key));
  while (chosen.length < prior.length + n && pool.length) {
    let best = -1;
    let bestScore = -Infinity;
    pool.forEach((c, i) => {
      let s = c.score;
      s -= 2 * chosen.filter((x) => x.cuisine === c.recipe.cuisine).length;
      s -= 1.5 * chosen.filter((x) => mainProtein(x) === mainProtein(c.recipe)).length;
      const exploring = chosen.filter((x) => x.tags.includes("explore")).length;
      if (c.recipe.tags.includes("explore") && exploring >= 1) s -= 10;
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    });
    chosen.push(pool[best].recipe);
    pool.splice(best, 1);
  }
  return chosen.slice(prior.length);
}

/**
 * Weekend dinners cooked fresh, like a Sunday roast or a Saturday steak: Saturday
 * first, then Sunday, skipping days that are cook days or already gone.
 */
export function weekendFresh(
  profile: LifeProfile,
  start: string,
  sessions: { date: string }[],
  ranked: Ranked[],
  today: string,
): WeekPlan["fresh"] {
  const n = profile.routine.weekendFresh;
  if (!n) return [];
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const weekday = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weekend = [...days.filter((d) => weekday(d) === 5), ...days.filter((d) => weekday(d) === 6)].filter(
    (d) => d >= today && !sessions.some((s) => s.date === d),
  );
  const picks = pickSpread(
    ranked.filter((r) => r.recipe.tags.includes("weekend")),
    n,
  );
  return weekend
    .slice(0, n)
    .map((date, i) => ({ date, slot: "dinner" as const, recipe: picks[i % Math.max(1, picks.length)]?.key ?? "" }))
    .filter((f) => f.recipe);
}

/** Cook sessions of a meal week starting on `start`, from the routine. */
const daysUntil = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const weekdayOf = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;

export function sessionDates(
  start: string,
  cooks: CookSession[],
): { date: string; start: number; minutes?: number | null }[] {
  const startWeekday = (new Date(`${start}T00:00:00Z`).getUTCDay() + 6) % 7;
  return cooks
    .map((c) => ({
      date: addDays(start, (c.weekday - startWeekday + 7) % 7),
      start: c.start,
      ...(c.minutes ? { minutes: c.minutes } : {}),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
}

/**
 * Cook sessions already gone when the week is planned late (earlier days, and today's
 * once `now`, minutes after midnight, is past them) are replaced by one catch-up
 * session: today at the latest of their times while that is still to come, otherwise
 * tomorrow at that time. So the plan never counts on food nobody cooked, nor puts a
 * cook at a time already gone. None is added on a day with a session of its own.
 */
export function catchUp<T extends { date: string; start: number }>(sessions: T[], today: string, now = 0): T[] {
  const gone = (x: T) => x.date < today || (x.date === today && x.start < now);
  const past = sessions.filter(gone);
  if (!past.length) return sessions;
  const future = sessions.filter((x) => !gone(x));
  const latest = Math.max(...past.map((x) => x.start));
  const day = latest >= now ? today : addDays(today, 1);
  if (future.some((x) => x.date === day)) return future;
  return [{ ...past[past.length - 1], date: day, start: latest }, ...future];
}

/** A week's sessions from the routine as a week planned on `today` at `now` can still hold them. */
function sessionsLeft<T extends { date: string; start: number }>(
  start: string,
  sessions: T[],
  today: string,
  now: number,
) {
  const end = addDays(start, 7);
  return catchUp(sessions, today, now).filter((x) => x.date < end);
}

/**
 * A whole week in one go: two mains per cook session, a breakfast batch on the
 * first session, a daily breakfast for the gaps, and the shake. Portions are left
 * at zero for sizeCooks to fill in. Given the kitchen, the mains are chosen as a set
 * that buys and wastes little (`planCombo`), and the plan says what it costs;
 * without it, they are the menu's top picks spread out. Given `variety`, the mains
 * take turns with what the weeks before had you eat.
 */
export function suggestWeek(
  profile: LifeProfile,
  start: string,
  ratings: Rating[],
  lastHad: LastHad,
  spare: Record<string, number>,
  today: string,
  mode: WeekMode = "batch",
  kitchen?: Kitchen & { cheaper?: boolean },
  variety?: Variety,
  now = 0,
): WeekPlan {
  const plan =
    mode === "fresh"
      ? suggestFreshWeek(profile, start, ratings, lastHad, spare, today, variety, now)
      : suggestBatchWeek(profile, start, ratings, lastHad, spare, today, variety, now);
  if (!kitchen) return plan;
  const ranked = rank(profile, "main", ratings, lastHad, spare, today, variety).filter(
    (r) => !r.recipe.tags.includes("weekend"),
  );
  return combine(plan, profile, ranked, today, kitchen, now);
}

/** Days of the meal week from `start` still to come, today included: all seven before it starts. */
export function daysLeft(start: string, today: string): number {
  return Math.max(0, daysUntil(today > start ? today : start, addDays(start, 7)));
}

/** A week with this many days left or fewer is planned lean, for just those days. */
export const SHORT_WEEK_DAYS = 2;

export function isShortWeek(start: string, today: string): boolean {
  const n = daysLeft(start, today);
  return n >= 1 && n <= SHORT_WEEK_DAYS;
}

/** Today's dinner can still be bought and cooked up to this long after its usual time. */
const LATE_DINNER = 120;

/** The dinners a week still has: each day left, today's while there is time to make it. */
export function dinnersLeft(profile: LifeProfile, start: string, today: string, now = 0): string[] {
  const out: string[] = [];
  for (let d = today > start ? today : start; d < addDays(start, 7); d = addDays(d, 1))
    if (d > today || now < profile.routine.dinner + LATE_DINNER) out.push(d);
  return out;
}

/**
 * A short week's one shop: on the first day with a dinner to buy for, at the
 * routine's shop time that weekday when it is still to come and an hour before
 * dinner or earlier, and otherwise an hour before dinner (or now, when that has gone).
 */
export function shortWeekShop(profile: LifeProfile, date: string, today: string, now = 0): Trip {
  const latest = profile.routine.dinner - 60;
  const from = date === today ? Math.ceil(now / 5) * 5 : 0;
  const routine = profile.routine.fresh.trips
    .filter((t) => t.weekday === weekdayOf(date) && t.start >= from && t.start <= latest)
    .map((t) => t.start)
    .sort((a, b) => a - b);
  return { id: `trip-${date}`, date, start: Math.min(23 * 60 + 55, routine[0] ?? Math.max(latest, from)) };
}

/**
 * A week planned with two days or fewer left: only what those days need. Each dinner
 * still to come is cooked fresh, one portion eaten that evening, picked from the menu
 * (quick dishes on weeknights). Lunches come from cooked portions in the kitchen, or
 * stay unplanned; breakfasts and shakes are the daily ones; nothing is batch cooked;
 * and one shop buys it all, before the first dinner.
 */
export function suggestShortWeek(
  profile: LifeProfile,
  start: string,
  ratings: Rating[],
  lastHad: LastHad,
  spare: Record<string, number>,
  today: string,
  now = 0,
  variety?: Variety,
): WeekPlan {
  const ranked = rank(profile, "main", ratings, lastHad, spare, today, variety);
  // The routine's short weeknight cook is how long a weeknight dinner may take.
  const limits = profile.routine.fresh.cooks.map((c) => c.minutes ?? 0).filter((m) => m > 0);
  const quick = limits.length ? Math.min(...limits) : null;
  const picks: Recipe[] = [];
  const fresh: WeekPlan["fresh"] = [];
  for (const date of dinnersLeft(profile, start, today, now)) {
    const weeknight = weekdayOf(date) < 5;
    const left = ranked.filter(
      (r) => !picks.some((p) => p.key === r.recipe.key) && !(weeknight && r.recipe.tags.includes("weekend")),
    );
    const inTime = weeknight && quick ? left.filter((r) => r.recipe.totalMin <= quick) : left;
    // Nothing fits the time: the quickest few, rather than no dinner at all.
    const pool = inTime.length ? inTime : [...left].sort((a, b) => a.recipe.totalMin - b.recipe.totalMin).slice(0, 3);
    const pick = pickSpread(
      pool.map((r) => ({ ...r, score: r.score - (weeknight ? r.recipe.activeMin / 20 : 0) })),
      1,
      [],
      picks,
    )[0];
    if (!pick) continue;
    picks.push(pick);
    fresh.push({ date, slot: "dinner", recipe: pick.key });
  }
  const breakfasts = rank(profile, "breakfast", ratings, lastHad, spare, today);
  const dailyBreakfast = breakfasts.find((r) => r.recipe.daily)?.recipe ?? breakfasts[0]?.recipe;
  const shakes = rank(profile, "shake", ratings, lastHad, spare, today)
    .slice(0, 3)
    .map((r) => r.recipe.key);
  return {
    start,
    mode: "fresh",
    short: true,
    cooks: [],
    trips: fresh.length ? [shortWeekShop(profile, fresh[0].date, today, now)] : [],
    breakfast: dailyBreakfast?.key ?? "",
    shake: shakes[0] ?? "",
    shakes,
    fresh,
    out: [],
  };
}

/**
 * The week `planWeek` saves: with two days or fewer left, just those days
 * (`suggestShortWeek`) whatever the mode; otherwise the whole week (`suggestWeek`).
 * `now` is minutes after midnight, for what is still to come today. `variety` is
 * what the weeks before had you eat (variety.ts).
 */
export function suggestPlan(
  profile: LifeProfile,
  start: string,
  ratings: Rating[],
  lastHad: LastHad,
  spare: Record<string, number>,
  today: string,
  mode: WeekMode = "batch",
  kitchen?: Kitchen & { cheaper?: boolean },
  now = 0,
  variety?: Variety,
): WeekPlan {
  return isShortWeek(start, today)
    ? suggestShortWeek(profile, start, ratings, lastHad, spare, today, now, variety)
    : suggestWeek(profile, start, ratings, lastHad, spare, today, mode, kitchen, variety, now);
}

/** The menu's picks replaced by the set planCombo chooses, in the same sessions. */
function combine(
  plan: WeekPlan,
  profile: LifeProfile,
  ranked: Ranked[],
  today: string,
  kitchen: Kitchen & { cheaper?: boolean },
  now = 0,
): WeekPlan {
  const isMain = (c: Cook) => recipe(c.recipe)?.meal === "main";
  const mains = plan.cooks.filter(isMain);
  const times = sessionsLeft(
    plan.start,
    sessionDates(plan.start, plan.mode === "fresh" ? profile.routine.fresh.cooks : profile.routine.cooks),
    today,
    now,
  );
  const sessions: ComboSession[] = [];
  const greedy: Recipe[][] = [];
  for (const c of mains) {
    let i = sessions.findIndex((s) => s.date === c.date && s.start === c.start);
    if (i < 0) {
      const minutes = times.find((t) => t.date === c.date && t.start === c.start)?.minutes ?? null;
      i = sessions.push({ date: c.date, start: c.start, minutes, dishes: 0 }) - 1;
      greedy.push([]);
    }
    sessions[i].dishes++;
    greedy[i].push(recipe(c.recipe)!);
  }
  const rest = { ...plan, cooks: plan.cooks.filter((c) => !isMain(c)) };
  const found = planCombo({ week: rest, sessions, ranked, greedy, kitchen, cheaper: kitchen.cheaper });
  if (!found) return plan;
  // The breakfast batch comes back too: it may have grown to finish a pack.
  const { cooks, rest: others, ...cost } = found.week;
  return {
    ...plan,
    cooks: [...cooks, ...(others ?? rest.cooks)],
    cost: { ...cost, ...(found.cheaper ? { cheaper: found.cheaper.pence + found.cheaper.waste } : {}) },
  };
}

function suggestBatchWeek(
  profile: LifeProfile,
  start: string,
  ratings: Rating[],
  lastHad: LastHad,
  spare: Record<string, number>,
  today: string,
  variety?: Variety,
  now = 0,
): WeekPlan {
  const allMains = rank(profile, "main", ratings, lastHad, spare, today, variety);
  const mains = allMains.filter((r) => !r.recipe.tags.includes("weekend"));
  const sessions = sessionsLeft(start, sessionDates(start, profile.routine.cooks), today, now);
  // Each session cooks for the days until the next one. Two mains for that, but
  // one when it only covers a day or two (a week planned late), so a catch-up
  // cook is one pan, not the whole week's cooking on one evening.
  const mainsFor = sessions.map((x, i) => (daysUntil(x.date, sessions[i + 1]?.date ?? addDays(start, 7)) <= 2 ? 1 : 2));
  const picks = pickSpread(
    mains,
    mainsFor.reduce((a, b) => a + b, 0),
  );
  const breakfasts = rank(profile, "breakfast", ratings, lastHad, spare, today);
  // A breakfast batch is worth it for three mornings or more; fewer, and the daily breakfast covers them.
  const batchBreakfast =
    sessions[0] && daysUntil(sessions[0].date, addDays(start, 7)) >= 3
      ? breakfasts.find((r) => !r.recipe.daily)?.recipe
      : undefined;
  const dailyBreakfast = breakfasts.find((r) => r.recipe.daily)?.recipe;
  const shakes = rank(profile, "shake", ratings, lastHad, spare, today)
    .slice(0, 3)
    .map((r) => r.recipe.key);
  const cooks: Cook[] = [];
  let used = 0;
  sessions.forEach((s, i) => {
    for (const r of picks.slice(used, used + mainsFor[i]))
      cooks.push({ id: `${s.date}-${r.key}`, recipe: r.key, date: s.date, start: s.start, portions: 0, scale: 1 });
    used += mainsFor[i];
  });
  if (batchBreakfast && sessions[0])
    cooks.push({
      id: `${sessions[0].date}-${batchBreakfast.key}`,
      recipe: batchBreakfast.key,
      date: sessions[0].date,
      start: sessions[0].start,
      portions: 0,
      scale: 1,
    });
  return {
    start,
    cooks,
    breakfast: dailyBreakfast?.key ?? batchBreakfast?.key ?? "",
    shake: shakes[0] ?? "",
    shakes,
    fresh: weekendFresh(profile, start, sessions, allMains, today),
    out: [],
  };
}

/**
 * A fresh week: one dish per short session, each feeding the days until the next,
 * so nothing has to wait in the freezer, and the routine's shop trips. A dish must
 * fit the session's time; rice dishes (one day in the fridge) go to sessions that
 * only cover a day. The last session also feeds next week's first meals, before
 * next week's first cook. The mornings use the daily breakfast, so no session cooks
 * two things.
 */
function suggestFreshWeek(
  profile: LifeProfile,
  start: string,
  ratings: Rating[],
  lastHad: LastHad,
  spare: Record<string, number>,
  today: string,
  variety?: Variety,
  now = 0,
): WeekPlan {
  const until = lastFeedsUntil(start, "fresh", profile.routine);
  const allMains = rank(profile, "main", ratings, lastHad, spare, today, variety);
  const ranked = allMains.filter((r) => !r.recipe.tags.includes("weekend"));
  const sessions = sessionsLeft(start, sessionDates(start, profile.routine.fresh.cooks), today, now);
  const picks: Recipe[] = [];
  const cooks: Cook[] = [];
  sessions.forEach((x, i) => {
    const covers = daysUntil(x.date, sessions[i + 1]?.date ?? until);
    const weeknight = (new Date(`${x.date}T00:00:00Z`).getUTCDay() + 6) % 7 < 5;
    const left = ranked.filter((r) => !picks.some((p) => p.key === r.recipe.key));
    const inTime = left.filter((r) => !x.minutes || r.recipe.totalMin <= x.minutes);
    // Dishes that stay safe in the fridge for every day the session feeds, when there are any.
    const safe = inTime.filter((r) => r.recipe.keeps.fridgeDays >= covers);
    const fits = (safe.length ? safe : inTime).map((r) => ({
      ...r,
      score: r.score - (weeknight ? r.recipe.activeMin / 20 : 0),
    }));
    // Nothing fits the time: the quickest dish left, rather than no cook at all.
    const pick =
      pickSpread(fits, 1, [], picks)[0] ?? [...left].sort((a, b) => a.recipe.totalMin - b.recipe.totalMin)[0]?.recipe;
    if (!pick) return;
    picks.push(pick);
    cooks.push({ id: `${x.date}-${pick.key}`, recipe: pick.key, date: x.date, start: x.start, portions: 0, scale: 1 });
  });
  const breakfasts = rank(profile, "breakfast", ratings, lastHad, spare, today);
  const dailyBreakfast = breakfasts.find((r) => r.recipe.daily)?.recipe ?? breakfasts[0]?.recipe;
  const shakes = rank(profile, "shake", ratings, lastHad, spare, today)
    .slice(0, 3)
    .map((r) => r.recipe.key);
  const trips: Trip[] = firstShopFirst(
    start,
    today,
    sessionsLeft(start, sessionDates(start, profile.routine.fresh.trips), today, now).map((t) => ({
      id: `trip-${t.date}`,
      date: t.date,
      start: t.start,
    })),
    now,
  );
  return {
    start,
    mode: "fresh",
    cooks,
    trips,
    breakfast: dailyBreakfast?.key ?? "",
    shake: shakes[0] ?? "",
    shakes,
    fresh: weekendFresh(profile, start, sessions, allMains, today),
    out: [],
  };
}
