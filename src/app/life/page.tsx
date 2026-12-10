import type { Metadata } from "next";
import Link from "next/link";
import { requireOwner } from "@/lib/auth/access";
import { addDays } from "@/lib/dates/week";
import { asLeftover, type Leftover } from "@/lib/life/leftovers";
import { lifeMinutes, loadLife } from "@/lib/life/load";
import { plannedShortfall, portionMacros } from "@/lib/life/nutrition";
import { keptCold, spare, weekDays, type WeekPlan } from "@/lib/life/planner";
import { recipe } from "@/lib/life/recipes";
import { portionCost } from "@/lib/life/combo";
import { buildList, goodStock, listTotal, money } from "@/lib/life/shopping";
import {
  cookedIds,
  kitchenFor,
  mealMacros,
  mealRecipe,
  remainingNeeds,
  tripLists,
  unlogged,
  weekView,
  type LifeState,
  type WeekView as MealWeek,
} from "@/lib/life/state";
import { daysLeft, dinnersLeft, isShortWeek, rank } from "@/lib/life/suggest";
import { ErrorNote, Tabs } from "@/components/ui";
import { ActionButton } from "./kit";
import { planWeek } from "./actions";
import { clock, dayLabel, LifeHeader, SetupCard, weekRange, weekdayShort } from "./parts";
import { AteThem, RateEaten, WeekView, type Alt, type CookGroup, type DayView, type WeekCostView } from "./week-view";
import { toRate } from "@/lib/life/to-rate";
import { loadToday } from "@/lib/money/load";
import { withFoodBudget } from "@/lib/portal/money";

export const metadata: Metadata = { title: "Meals" };
export const dynamic = "force-dynamic";

export default async function MealsPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  // All start at once: life_read checks for the owner itself; Money gives the shop its budget when Life has none.
  const [, loaded, params, moneyToday] = await Promise.all([requireOwner(), loadLife(), searchParams, loadToday()]);
  if (loaded.error !== undefined) {
    return (
      <div className="space-y-6">
        <LifeHeader title="Meals" />
        <ErrorNote message={loaded.error} />
      </div>
    );
  }
  // The shop's budget: Life's own, or Money's groceries a week when that's blank.
  const s = withFoodBudget(loaded.state, moneyToday?.data ?? null);
  const which = params.week === "next" ? "next" : "this";
  const v = weekView(s, which);
  const end = addDays(v.start, 6);
  // This week unplanned with two days or fewer left: plan just those, or move on to the next.
  const short = which === "this" && !v.plan && isShortWeek(v.start, s.today);
  // In the last two days of a week, the next one wants planning and shopping.
  const nudge = which === "this" && !s.next.plan && s.today >= addDays(s.next.start, -2) && !short;
  // Dishes eaten this week and not rated: a star each, so the planner learns what you like.
  const rateNow =
    which === "this" ? toRate(s.meals, s.ratings, s.today).map((key) => ({ key, name: recipe(key)?.name ?? key })) : [];
  // Next week planned itself when this week's last cook was logged: say so, and where.
  const plannedItself = which === "this" && Boolean(s.next.plan?.auto);
  // The planned days, built once for the header's protein count and the week below.
  const days = v.plan ? dayViews(s, v) : [];
  const shortDays = days.filter((d) => d.short > 0).length;
  return (
    <div className="space-y-6">
      <LifeHeader eyebrow={weekRange(v.start, end)} title="Meals">
        {s.targets ? (
          <>
            {s.kcal.toLocaleString("en-GB")} kcal and {s.targets.protein} g protein a day. Portions are sized to your
            calories
            {shortDays > 0 ? (
              <>
                ; {shortDays === 1 ? "1 day is" : `${shortDays} days are`} short on protein. A breakfast or shake with
                more protein closes the gap.
              </>
            ) : (
              "."
            )}
          </>
        ) : s.setUp ? (
          <>
            Log a weigh-in on{" "}
            <Link href="/life/body" className="text-mint underline">
              Body
            </Link>{" "}
            to work out your targets. Until then portions are sized to {s.kcal.toLocaleString("en-GB")} kcal a day.
          </>
        ) : (
          "Pick the week's recipes, and the plan works out the cooking, the shopping and the freezer."
        )}
      </LifeHeader>
      {!s.setUp && <SetupCard />}
      <Tabs
        current={which}
        tabs={[
          { key: "this", label: "This week", href: "/life" },
          { key: "next", label: `Next week${s.next.plan ? "" : " · plan it"}`, href: "/life?week=next" },
        ]}
      />
      {nudge && (
        <Link
          href="/life?week=next"
          className="flex flex-wrap items-center justify-between gap-3 card-life ring-mint/30 transition hover:ring-mint/50"
        >
          <span className="min-w-0">
            <span className="block font-semibold">
              Next week starts {dayLabel(s.next.start, s.today).toLowerCase()}
            </span>
            <span className="text-sm text-body">Plan it now so the shopping can arrive before the first cook.</span>
          </span>
          <span className="text-sm text-mint">Plan next week →</span>
        </Link>
      )}
      {plannedItself && (
        <Link
          href="/life?week=next"
          className="flex flex-wrap items-center justify-between gap-3 card-life transition hover:ring-mint/30"
        >
          <span className="min-w-0">
            <span className="block font-semibold">Next week is planned</span>
            <span className="text-sm text-body">
              It planned itself once this week&apos;s last cook was done. Swap anything you like.
            </span>
          </span>
          <span className="text-sm text-mint">See next week →</span>
        </Link>
      )}
      {rateNow.length > 0 && <RateEaten dishes={rateNow} />}
      {v.plan ? (
        <Planned key={v.start} s={s} v={v} days={days} />
      ) : short ? (
        <ShortWeek s={s} v={v} />
      ) : (
        <Unplanned s={s} v={v} />
      )}
    </div>
  );
}

function alts(s: LifeState, meal: "main" | "breakfast" | "shake", weekend = false): Alt[] {
  const spareStock = Object.fromEntries(
    goodStock(s.stock, s.today)
      .filter((x) => x.qty > 0)
      .map((x) => [x.item, x.qty]),
  );
  return rank(s.profile, meal, s.ratings, s.lastHad, spareStock, s.today)
    .filter((r) => (weekend ? true : !r.recipe.tags.includes("weekend")))
    .map((r) => {
      const m = portionMacros(r.recipe);
      return {
        key: r.recipe.key,
        name: r.recipe.name,
        cuisine: r.recipe.cuisine,
        minutes: r.recipe.totalMin,
        kcal: Math.round(m.kcal),
        protein: Math.round(m.protein),
        reasons: r.reasons,
        stars: s.ratings.find((x) => x.recipe === r.recipe.key)?.stars ?? null,
        explore: r.recipe.tags.includes("explore"),
        daily: Boolean(r.recipe.daily),
        pence: portionCost(r.recipe, s.products),
      };
    });
}

function Unplanned({ s, v }: { s: LifeState; v: MealWeek }) {
  const menu = alts(s, "main").slice(0, 6);
  const batchCooks = s.profile.routine.cooks.length;
  const fresh = s.profile.routine.fresh;
  return (
    <section className="space-y-5 card-life">
      <div className="space-y-2">
        <h2 className="text-xl font-semibold">Plan this week in one tap</h2>
        <p className="text-sm text-body">
          Picks recipes from what you like, sizes every portion to your target, and builds the shopping. Swap anything
          afterwards.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2 rounded-xl bg-white/5 p-3">
          <p className="font-medium">Batch week</p>
          <p className="text-sm text-muted">
            {batchCooks} long {batchCooks === 1 ? "cook" : "cooks"} of two dishes and one shop. Some portions go in the
            freezer.
          </p>
          <ActionButton
            action={planWeek.bind(null, v.start, "batch")}
            className="mt-auto btn-life w-full"
            done="Planned a batch week."
          >
            Plan a batch week
          </ActionButton>
        </div>
        <div className="flex min-w-0 flex-col gap-2 rounded-xl bg-white/5 p-3">
          <p className="font-medium">Fresh week</p>
          <p className="text-sm text-muted">
            {fresh.cooks.length} short {fresh.cooks.length === 1 ? "cook" : "cooks"} of one dish and{" "}
            {fresh.trips.length} small {fresh.trips.length === 1 ? "shop" : "shops"}. Nothing goes in the freezer.
          </p>
          <ActionButton
            action={planWeek.bind(null, v.start, "fresh")}
            className="mt-auto btn-soft w-full"
            done="Planned a fresh week."
          >
            Plan a fresh week
          </ActionButton>
        </div>
      </div>
      <p className="text-xs text-faint">
        For {weekRange(v.start, addDays(v.start, 6))}. Change the cook and shop days in{" "}
        <Link href="/life/settings#fresh" className="text-mint underline">
          Settings
        </Link>
        .
      </p>
      {menu.length > 0 && (
        <div className="space-y-2">
          <p className="eyebrow">Top of your menu</p>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {menu.map((m) => (
              <li key={m.key} className="min-w-0 rounded-xl bg-white/5 p-3">
                <Link href={`/life/recipes/${m.key}`} className="block font-medium hover:underline">
                  {m.name}
                </Link>
                <p className="text-xs text-muted">
                  {m.cuisine} · {m.kcal} kcal · {m.protein} g protein
                </p>
                {m.reasons[0] && <p className="text-xs text-mint">{m.reasons[0]}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/**
 * This week unplanned with two days or fewer left: plan just those days, lean (a fresh
 * dinner each night and one small shop, no batch cook), or skip to next week.
 */
function ShortWeek({ s, v }: { s: LifeState; v: MealWeek }) {
  const dinners = dinnersLeft(s.profile, v.start, s.today, lifeMinutes(s.today));
  const left = daysLeft(v.start, s.today);
  const shopDay = dinners[0] ? dayLabel(dinners[0], s.today).toLowerCase() : "";
  return (
    <section className="space-y-4 card-life" aria-labelledby="short-week-title">
      <div className="space-y-2">
        <h2 id="short-week-title" className="text-xl font-semibold">
          {left === 1 ? "This week ends today" : "This week ends tomorrow"}
        </h2>
        <p className="text-sm text-body">
          {dinners.length
            ? `Plan just what's left: ${dinners.length === 1 ? "one dinner" : `${dinners.length} dinners`} cooked fresh on the night, lunches from what's in the fridge, and one small shop ${shopDay}. No batch cook.`
            : "Dinner has been and gone, so there's nothing left to plan here. Next week is the one to plan."}
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        {dinners.length > 0 && (
          <ActionButton
            action={planWeek.bind(null, v.start)}
            className="btn-life w-full sm:w-auto"
            done="Planned the rest of this week."
          >
            Plan the rest of this week
          </ActionButton>
        )}
        <Link href="/life?week=next" className={`${dinners.length ? "btn-soft" : "btn-life"} w-full sm:w-auto`}>
          {s.next.plan ? "See next week" : "Plan next week instead"}
        </Link>
      </div>
      <p className="text-xs text-faint">
        Next week starts {dayLabel(s.next.start, s.today).toLowerCase()},{" "}
        {weekRange(s.next.start, addDays(s.next.start, 6))}.
      </p>
    </section>
  );
}

/** Cooked food in the kitchen a meal can be eaten from in place of the plan. */
function leftoversOf(s: LifeState): Leftover[] {
  return s.open.flatMap((b) => {
    const r = recipe(b.recipe);
    return r && b.remaining > 0 ? [asLeftover(b, r)] : [];
  });
}

/**
 * What the week costs as planned, in two lines: the food and what there is to buy,
 * then what is likely to go off and the price per 1,000 kcal (food only: the cupboard
 * lasts for weeks). Shown until the week's food is bought.
 */
function costView(plan: WeekPlan): WeekCostView | null {
  const c = plan.cost;
  if (!c || plan.shop?.deliveredOn || plan.trips?.some((t) => t.doneOn)) return null;
  const food = c.pence - c.cupboard;
  const shops = plan.mode === "fresh" ? ` over ${c.trips} ${c.trips === 1 ? "shop" : "shops"}` : "";
  const saves = c.cheaper !== undefined ? c.pence + c.waste - c.cheaper : 0;
  return {
    food: `Food about ${money(food)}${c.cupboard ? ` + ${money(c.cupboard)} cupboard` : ""} · ${c.items} ${c.items === 1 ? "thing" : "things"} to buy${shops}`,
    detail: `${c.waste >= 50 ? `About ${money(c.waste)} likely to go off` : "Next to nothing left to go off"}${c.kcal ? ` · ${money(Math.round((food * 1000) / c.kcal))} per 1,000 kcal` : ""}`,
    saves: saves >= 50 ? saves : null,
  };
}

/** A fresh week's shopping in a line: the next shop, and the week against the budget. */
function freshShops(s: LifeState, v: MealWeek): { title: string; detail: string } {
  const { open, done } = tripLists(s, v);
  const next = open.find((t) => t.lines.some((l) => l.packs > 0));
  const spent = done.reduce((t, x) => t + (x.pence ?? 0), 0);
  const ahead = open.reduce((t, x) => t + listTotal(x.lines).food, 0);
  const budget = s.profile.shopping.budgetPence;
  const week = `The week's food ${money(spent + ahead)}${budget ? ` of ${money(budget)}` : ""}`;
  if (!next) return { title: "Shopping is in", detail: `Everything for the week is in the kitchen. ${week}.` };
  const t = listTotal(next.lines);
  const later = open.filter((x) => x !== next && x.lines.some((l) => l.packs > 0)).length;
  return {
    title: `Next shop: ${dayLabel(next.trip.date, s.today)} · ${clock(next.trip.start)}`,
    detail: `${t.packs} ${t.packs === 1 ? "pack" : "packs"} · ${t.estimated ? "about " : ""}${money(t.pence)}${later ? ` · then ${later} more ${later === 1 ? "shop" : "shops"}` : ""} · ${week}`,
  };
}

/** The plan's days from the day it was made, each with its meals, totals and protein shortfall. */
function dayViews(s: LifeState, v: MealWeek): DayView[] {
  const plan = v.plan!;
  const from = plan.createdOn ?? plan.start;
  return weekDays(plan.start)
    .filter((date) => date >= from)
    .map((date) => {
      const meals = v.placements
        .filter((p) => p.date === date)
        .sort((a, b) => a.time - b.time)
        .map((p) => {
          const log = s.meals.find((x) => x.day === date && x.slot === p.slot);
          // A meal logged shows what was eaten, even when the plan has changed its dish since.
          const key = mealRecipe(p, log);
          const r = key ? recipe(key) : undefined;
          const m = mealMacros(p, log);
          return {
            id: p.id,
            slot: p.slot,
            time: clock(p.time),
            recipe: key,
            name: r?.name ?? null,
            source: p.source,
            storage: p.storage ?? null,
            defrost: p.defrostOn ? weekdayShort(p.defrostOn) : null,
            kcal: m?.kcal ?? 0,
            protein: m?.protein ?? 0,
            status: log?.status ?? null,
          };
        });
      return {
        date,
        label: dayLabel(date, s.today),
        past: date < s.today,
        today: date === s.today,
        meals,
        kcal: meals.reduce((t, m) => t + m.kcal, 0),
        protein: meals.reduce((t, m) => t + m.protein, 0),
        // Days still ahead (today included) that the plan leaves short on protein; past ones are the score's.
        short: date < s.today ? 0 : plannedShortfall(meals, s.targets?.protein ?? null),
        notes: v.reminders
          .filter((r) => r.date === date && (r.kind === "defrost" || r.kind === "freeze"))
          .map((r) => `${clock(r.time)} · ${r.text}`),
      };
    });
}

function Planned({ s, v, days }: { s: LifeState; v: MealWeek; days: DayView[] }) {
  const plan = v.plan!;
  const cooked = cookedIds(s, plan.start);
  const left = spare(plan, v.placements);
  const groups: CookGroup[] = [];
  for (const c of [...plan.cooks].sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)) {
    const r = recipe(c.recipe);
    if (!r) continue;
    const key = `${c.date}-${c.start}`;
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, label: `${dayLabel(c.date, s.today)} · ${clock(c.start)}`, date: c.date, items: [] };
      groups.push(g);
    }
    const m = portionMacros(r);
    const spareOnes = left.find((x) => x.cookId === c.id)?.portions ?? 0;
    g.items.push({
      id: c.id,
      recipe: r.key,
      name: r.name,
      meal: r.meal,
      portions: c.portions,
      kcal: Math.round(m.kcal * c.scale),
      protein: Math.round(m.protein * c.scale),
      minutes: r.totalMin,
      cooked: cooked.has(c.id),
      spare: spareOnes,
      spareCold: keptCold(plan, c, spareOnes),
      why: c.why?.[0],
    });
  }
  // The week's kitchen, as its lists see it: next week's is what this week leaves.
  const lines = buildList(
    remainingNeeds(s, v),
    kitchenFor(s, v),
    s.products,
    s.profile.food,
    plan.shop?.deliveredOn ?? null,
  );
  const total = listTotal(lines);
  const shops = plan.mode === "fresh" ? freshShops(s, v) : null;
  const missing = v.start === s.weekStart ? unlogged(s, s.today).length : 0;
  const nothing = v.placements.filter(
    (p) => p.source === "none" && p.date >= s.today && (p.slot === "lunch" || p.slot === "dinner"),
  ).length;

  return (
    <div className="space-y-6">
      {missing > 0 && (
        <section className="flex flex-wrap items-center justify-between gap-3 card-life">
          <p className="text-sm">
            {missing} past {missing === 1 ? "meal is" : "meals are"} not ticked.
          </p>
          <AteThem />
        </section>
      )}
      <Link
        href={v.start === s.weekStart ? "/life/kitchen" : "/life/kitchen?week=next"}
        className="flex flex-wrap items-center justify-between gap-3 card-life transition hover:ring-mint/30"
      >
        {shops ? (
          <span className="min-w-0">
            <span className="block font-semibold">{shops.title}</span>
            <span className="text-sm text-body">{shops.detail}</span>
          </span>
        ) : (
          <span className="min-w-0">
            <span className="block font-semibold">
              {plan.shop?.deliveredOn
                ? total.packs
                  ? "Top-ups"
                  : "Shopping is in"
                : plan.shop?.orderedOn
                  ? "Order placed"
                  : "Shopping list"}
            </span>
            <span className="text-sm text-body">
              {plan.shop?.deliveredOn && !total.packs
                ? "Everything for the week is in the kitchen."
                : plan.shop?.deliveredOn
                  ? `${total.packs} ${total.packs === 1 ? "thing" : "things"} short since the delivery · ${money(total.pence)}`
                  : `${total.packs} ${total.packs === 1 ? "pack" : "packs"} · food ${total.estimated ? "about " : ""}${money(total.food)}${s.profile.shopping.budgetPence ? ` of ${money(s.profile.shopping.budgetPence)}` : ""}${total.cupboard ? ` + ${money(total.cupboard)} cupboard` : ""}`}
            </span>
          </span>
        )}
        <span className="text-sm text-mint">Open the list →</span>
      </Link>
      <WeekView
        start={plan.start}
        today={s.today}
        groups={groups}
        days={days}
        nothing={nothing}
        daily={{ breakfast: plan.breakfast, shake: plan.shake, shakes: plan.shakes ?? [] }}
        options={{
          main: alts(s, "main"),
          breakfast: alts(s, "breakfast"),
          shake: alts(s, "shake"),
          fresh: alts(s, "main", true),
        }}
        canReplan={!s.batches.some((b) => b.planStart === plan.start)}
        mode={plan.mode ?? "batch"}
        short={Boolean(plan.short)}
        shops={plan.trips?.length ?? 0}
        cost={costView(plan)}
        leftovers={leftoversOf(s)}
        proteinTarget={s.targets?.protein ?? null}
      />
      <p className="text-sm text-muted">
        Your meals, cooking and gym are on the{" "}
        <Link
          href="/schedule"
          className="text-bright underline decoration-white/30 underline-offset-2 hover:text-white"
        >
          Schedule
        </Link>{" "}
        and in Google Calendar. They follow this plan, and move around study when they clash.
      </p>
    </div>
  );
}
