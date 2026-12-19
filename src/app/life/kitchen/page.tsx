import type { Metadata } from "next";
import { requireOwner } from "@/lib/auth/access";
import { addDays, shortDate } from "@/lib/dates/week";
import { labelTags, TAG_LABELS } from "@/lib/life/allergens";
import { fridgeEatBy, nextFineUntil } from "@/lib/life/leftovers";
import { linkDisagrees, packUnits } from "@/lib/life/pack";
import { lifeMinutes, loadLife } from "@/lib/life/load";
import { EARLIEST, LATEST, SHOP_MINUTES } from "@/lib/life/shop-move";
import { loadToday } from "@/lib/money/load";
import { freezeCount } from "@/lib/life/planner";
import { recipe, RECIPES } from "@/lib/life/recipes";
import {
  amount,
  AISLES,
  freezeText,
  listTotal,
  money,
  packLabel,
  pastItsDate,
  soonToUse,
  spareUntil,
  type ListLine,
  type Product,
} from "@/lib/life/shopping";
import { cupboardRows } from "@/lib/life/kitchen-read";
import { INGREDIENTS } from "@/lib/life/ingredients";
import { keepingNow } from "@/lib/life/keeping";
import { cookedIds, deliveryList, freezeToday, tripLists, weekView, type WeekView } from "@/lib/life/state";
import type { AgendaItem } from "@/lib/life/agenda";
import { attempt } from "@/lib/portal/data";
import { withFoodBudget } from "@/lib/portal/money";
import { loadScheduleWeek, resolveWeek } from "@/lib/portal/schedule";
import Link from "next/link";
import { eligible, sessionDates } from "@/lib/life/suggest";
import { ErrorNote, Tabs } from "@/components/ui";
import { clock, dayLabel, LifeHeader, weekdayShort, weekRange } from "../parts";
import { CupboardView, FridgeView } from "./views";
import { DoneTrips, ShopView, type SavedProduct, type ShopLine } from "./shop";

export const metadata: Metadata = { title: "Kitchen" };
export const dynamic = "force-dynamic";

export default async function KitchenPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; week?: string }>;
}) {
  const [, loaded, { tab = "shop", week }, money] = await Promise.all([
    requireOwner(),
    loadLife(),
    searchParams,
    loadToday(),
  ]);
  if (loaded.error !== undefined) {
    return (
      <div className="space-y-6">
        <LifeHeader title="Kitchen" />
        <ErrorNote message={loaded.error} />
      </div>
    );
  }
  // The shop's budget: Life's own, or Money's groceries a week when that's blank.
  const s = withFoodBudget(loaded.state, money?.data ?? null);
  const which = week === "next" ? "next" : "this";
  const v = weekView(s, which);
  const soon = soonToUse(s.stock, s.today);
  const past = pastItsDate(s.stock, s.today);
  const current = ["shop", "fridge", "cupboard"].includes(tab) ? tab : "shop";
  const portions = s.open.reduce((n, b) => n + b.remaining, 0);
  const q = (t: string) => `/life/kitchen?tab=${t}${which === "next" ? "&week=next" : ""}`;

  return (
    <div className="space-y-4">
      <LifeHeader
        eyebrow={`${which === "next" ? "Next week · " : ""}${weekRange(v.start, addDays(v.start, 6))}`}
        title="Kitchen"
        action={
          current !== "cupboard" && (
            <Link
              href={`/life/kitchen?tab=${current}${which === "next" ? "" : "&week=next"}`}
              className="text-sm text-mint hover:underline"
            >
              {which === "next" ? "← This week" : "Next week →"}
            </Link>
          )
        }
      />
      <Tabs
        current={current}
        tabs={[
          { key: "shop", label: "Shop", href: q("shop") },
          { key: "fridge", label: "Fridge", href: q("fridge"), count: portions },
          { key: "cupboard", label: "Cupboard", href: q("cupboard"), count: soon.length + past.length },
        ]}
      />
      {current === "shop" && (
        <Shop key={v.start} s={s} v={v} weekLeft={which === "this" ? (money?.view.week.left ?? null) : null} />
      )}
      {current === "fridge" && <Fridge s={s} v={v} />}
      {current === "cupboard" && <Cupboard s={s} />}
    </div>
  );
}

type S = NonNullable<Awaited<ReturnType<typeof loadLife>>["state"]>;

/** weekLeft: what's left of this week's amount in Money, so a shop shows what it leaves. */
function Shop({ s, v, weekLeft }: { s: S; v: WeekView; weekLeft: number | null }) {
  const plan = v.plan;
  if (!plan)
    return (
      <p className="card-life text-sm text-body">
        Plan {v.start === s.weekStart ? "this" : "next"} week on{" "}
        <Link href={v.start === s.weekStart ? "/life" : "/life?week=next"} className="text-mint underline">
          Meals
        </Link>{" "}
        first, and the list builds itself.
      </p>
    );
  if (plan.mode === "fresh") return <FreshShops s={s} v={v} weekLeft={weekLeft} />;
  const delivered = plan.shop?.deliveredOn ?? null;
  const { day: deliveryDay, lines } = deliveryList(s, v)!;
  const total = listTotal(lines);
  return (
    <ShopView
      start={plan.start}
      lines={lines.map((l) => shopLine(s, l, deliveryDay))}
      aisles={AISLES}
      total={{
        price: money(total.pence),
        food: money(total.food),
        cupboard: total.cupboard ? money(total.cupboard) : null,
        estimated: total.estimated,
        packs: total.packs,
        budget: s.profile.shopping.budgetPence ? money(s.profile.shopping.budgetPence) : null,
        over: s.profile.shopping.budgetPence !== null && total.food > s.profile.shopping.budgetPence,
      }}
      unchecked={unchecked(s, lines)}
      ordered={plan.shop?.orderedOn ? shortDate(plan.shop.orderedOn) : null}
      orderedTotal={plan.shop?.orderedPence != null ? money(plan.shop.orderedPence) : null}
      delivered={delivered ? shortDate(delivered) : null}
      deliveryDay={dayLabel(deliveryDay, s.today)}
      ticks={{ ticked: plan.shop?.ticked ?? [], missing: plan.shop?.missing ?? [], via: plan.shop?.via }}
      next={null}
      budgetPence={s.profile.shopping.budgetPence}
      weekLeftPence={weekLeft}
    />
  );
}

/**
 * A fresh week's shops: a list for each one still to do, in date order, and the
 * ones done. The week's food is the done shops' plus the lists still to buy.
 */
function FreshShops({ s, v, weekLeft }: { s: S; v: WeekView; weekLeft: number | null }) {
  const { open, done } = tripLists(s, v);
  const budget = s.profile.shopping.budgetPence;
  const spent = done.reduce((t, x) => t + (x.pence ?? 0), 0);
  const food = new Map(open.map((x) => [x.trip.id, listTotal(x.lines).food]));
  const week = spent + [...food.values()].reduce((t, x) => t + x, 0);
  // What a shop may spend: the week's budget less what's been spent and the other shops' lists.
  const share = (id: string) => (budget === null ? null : budget - week + (food.get(id) ?? 0));
  const titleOf = (id: string | null) => {
    const t = id ? v.plan?.trips?.find((x) => x.id === id) : undefined;
    return t ? tripTitle(t.date) : null;
  };
  // A shop moves within its meal week, from today on; one whose time has gone is missed.
  const now = lifeMinutes(s.today);
  const days: { date: string; label: string }[] = [];
  for (let d = s.today > v.start ? s.today : v.start; d <= addDays(v.start, 6); d = addDays(d, 1))
    days.push({ date: d, label: dayLabel(d, s.today) });
  const missed = (t: { date: string; start: number }) =>
    t.date < s.today || (t.date === s.today && t.start + SHOP_MINUTES <= now);
  // Where Move starts for a missed shop: the next quarter hour today, or tomorrow at its own time once today is over.
  const soon = Math.max(EARLIEST, Math.ceil((now + 1) / 15) * 15);
  const fromNow = (t: { start: number }) =>
    soon <= LATEST ? { date: s.today, start: soon } : { date: addDays(s.today, 1), start: t.start };
  return (
    <div className="space-y-8">
      {done.length > 0 && (
        <DoneTrips
          start={v.start}
          trips={done.map((t) => ({
            id: t.id,
            title: tripTitle(t.date),
            when: `Done ${shortDate(t.doneOn!)}`,
            price: t.pence ? money(t.pence) : null,
          }))}
        />
      )}
      {open.map(({ trip, lines, early, notFound }, i) => {
        const total = listTotal(lines);
        return (
          <ShopView
            key={trip.id}
            start={v.start}
            trip={{
              id: trip.id,
              title: tripTitle(trip.date),
              when: `${dayLabel(trip.date, s.today)} · ${clock(trip.start)}`,
              early,
              date: trip.date,
              start: trip.start,
              // Being ticked off in the shop is under way, not missed.
              missed: missed(trip) && !trip.ticked?.length,
              days,
              ...(missed(trip) ? { offer: fromNow(trip) } : {}),
            }}
            lines={lines.map((l) => shopLine(s, l, trip.date))}
            aisles={AISLES}
            total={{
              price: money(total.pence),
              food: money(total.food),
              cupboard: total.cupboard ? money(total.cupboard) : null,
              estimated: total.estimated,
              packs: total.packs,
              week: money(week),
              budget: budget ? money(budget) : null,
              over: budget !== null && week > budget,
            }}
            unchecked={unchecked(s, lines)}
            ordered={null}
            delivered={null}
            deliveryDay={dayLabel(trip.date, s.today)}
            ticks={{ ticked: trip.ticked ?? [], missing: trip.missing ?? [], via: trip.via }}
            notFound={notFound.map((n) => ({ line: shopLine(s, n.line, trip.date), to: titleOf(n.to) }))}
            next={titleOf(open[i + 1]?.trip.id ?? null)}
            budgetPence={share(trip.id)}
            weekLeftPence={weekLeft}
          />
        );
      })}
      {!open.length && <p className="card-life text-sm text-body">Every shop this week is done.</p>}
    </div>
  );
}

/** "Wednesday's shop". */
function tripTitle(date: string): string {
  const day = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  return `${day}'s shop`;
}

/** Staples nobody has said anything about yet, for the "Already have any of these?" card. */
function unchecked(s: S, lines: ListLine[]) {
  return lines
    .filter((l) => l.item.staple && l.packs > 0 && !s.stock.some((x) => x.item === l.item.key && x.status))
    .map((l) => ({ item: l.item.key, name: l.item.name }));
}

/** "75 g spare, goes off Sat" or "1.1 kg spare, kept for next week": what the plan does with a pack's rest. */
function spareNote(s: S, l: ListLine, boughtOn: string): string | null {
  if (l.spare <= 0 || l.item.staple) return null;
  const until = spareUntil(
    l,
    s.stock.find((x) => x.item === l.item.key),
    boughtOn,
  );
  return `${amount(l.item, l.spare)} spare, ${until ? `goes off ${weekdayShort(until)}` : "kept for next week"}`;
}

function shopLine(s: S, l: ListLine, boughtOn: string): ShopLine {
  return {
    item: l.item.key,
    name: l.item.name,
    aisle: l.item.aisle,
    need: amount(l.item, l.need),
    have: l.have > 0 ? amount(l.item, l.have) : null,
    packs: l.buys[0]?.packs ?? l.packs,
    pack: packLabel(l.packQty, l.packUnit),
    also: l.buys.slice(1).map((b) => ({
      name: b.product?.name ?? `${l.item.name} ${packLabel(b.packQty, b.packUnit)}`,
      packs: b.packs,
      pack: packLabel(b.packQty, b.packUnit),
      link: b.link,
    })),
    pence: l.pence,
    price: money(l.pence),
    estimate: l.priced === "estimate",
    spare: spareNote(s, l, boughtOn),
    link: l.link,
    product: l.product ? savedProduct(l.product) : null,
    saved: s.products
      .filter((p) => p.item === l.item.key)
      .sort((a, b) => b.packQty - a.packQty || a.url.localeCompare(b.url))
      .map(savedProduct),
    checks: l.checks.map((t) => ({ tag: t, label: TAG_LABELS[t] })),
    allChecks: labelTags(s.profile.food, l.item.watch, l.item.compound).map((t) => ({ tag: t, label: TAG_LABELS[t] })),
    freeze: l.freezeOnArrival,
    freezePart: l.freezePart
      ? { amount: amount(l.item, l.freezePart.qty), for: dayLabel(l.freezePart.for, s.today) }
      : null,
    firstUse: dayLabel(l.firstUse, s.today),
    uses: l.uses,
    staple: Boolean(l.item.staple),
    defaultPack: { qty: l.item.pack.qty, unit: l.item.pack.unit },
    units: packUnits(l.item),
    packCheck: packCheck(l),
  };
}

/** A saved product as the Shop tab shows and edits it. */
function savedProduct(p: Product): SavedProduct {
  return {
    name: p.name,
    url: p.url,
    packQty: p.packQty,
    packUnit: p.packUnit,
    pack: packLabel(p.packQty, p.packUnit),
    pence: p.pence,
    checked: p.checked,
  };
}

/** The link's own pack size, when the saved one disagrees with it. */
function packCheck(l: ListLine): string | null {
  const linked = l.product ? linkDisagrees(l.item, l.product) : null;
  return linked ? packLabel(linked.qty, linked.unit) : null;
}

/**
 * What is left to cook, by session, at the time the Schedule gives it: the same
 * time, and the same clash, as on the Schedule and in Google Calendar.
 */
async function Fridge({ s, v }: { s: S; v: WeekView }) {
  const plan = v.plan;
  const cooked = cookedIds(s, plan?.start);
  const left = (plan?.cooks ?? []).filter((c) => !cooked.has(c.id));
  // The Schedule's weeks these cooks fall in, arranged around study and events.
  const weeks = [...new Set(left.map((c) => resolveWeek(c.date).start))];
  const arranged = new Map<string, AgendaItem>();
  for (const w of await Promise.all(
    weeks.map((start) => attempt(() => loadScheduleWeek(resolveWeek(start), { life: { state: s } }))),
  )) {
    if (w.ok) for (const i of w.value.life) if (i.kind === "cook") arranged.set(i.key, i);
  }
  // The sessions the routine has this week; one that isn't is a catch-up for days planned too late.
  const routineSessions = plan
    ? sessionDates(plan.start, s.profile.routine.cooks).map((x) => `${x.date}:${x.start}`)
    : [];
  const groups = new Map<string, typeof left>();
  for (const c of [...left].sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)) {
    const key = `${c.date}:${c.start}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const lastDay = plan ? addDays(plan.start, 6) : s.today;
  const days: { date: string; label: string }[] = [];
  for (let d = s.today > (plan?.start ?? s.today) ? s.today : (plan?.start ?? s.today); d <= lastDay; d = addDays(d, 1))
    days.push({ date: d, label: dayLabel(d, s.today) });
  const sessions = [...groups.entries()].map(([key, cooks]) => {
    const { date, start } = cooks[0];
    const a = arranged.get(`${date}:cook:${start}`);
    return {
      key,
      date,
      start,
      when: dayLabel(date, s.today),
      time: a?.start ?? start,
      due: date <= s.today,
      note: a?.moved ?? a?.clash,
      clash: Boolean(a?.clash),
      catchUp: !routineSessions.includes(key) && date === plan?.createdOn,
      cooks: cooks.map((c) => ({
        id: c.id,
        name: recipe(c.recipe)?.name ?? c.recipe,
        recipe: c.recipe,
        portions: c.portions,
        freeze: freezeCount(plan!, c, v.placements),
      })),
    };
  });
  // "Today" and "Tomorrow" read lower case in a sentence; a weekday keeps its capital.
  const inSentence = (label: string) => (label === "Today" || label === "Tomorrow" ? label.toLowerCase() : label);
  const batches = s.open
    .map((b) => {
      const r = recipe(b.recipe);
      const keeps = { fridgeDays: r?.keeps.fridgeDays ?? 2 };
      const fridge = b.location === "fridge";
      const eatBy = fridge ? fridgeEatBy(b.cookedOn, keeps, b.fineUntil) : addDays(b.cookedOn, 90);
      const next = fridge && r ? nextFineUntil(b.cookedOn, keeps, b.fineUntil, s.today) : null;
      return {
        gid: b.gid,
        name: r?.name ?? b.recipe,
        recipe: b.recipe,
        cooked: dayLabel(b.cookedOn, s.today),
        remaining: b.remaining,
        portions: b.portions,
        location: b.location,
        eatBy: dayLabel(eatBy, s.today),
        late: fridge && eatBy < s.today,
        soon: fridge && eatBy <= addDays(s.today, 1),
        ownCall: fridge && Boolean(b.fineUntil),
        stillFine: next ? { until: next, label: inSentence(dayLabel(next, s.today)) } : null,
        canFreeze: Boolean(r?.keeps.freezes),
        rice: Boolean(r?.keeps.rice),
      };
    })
    .sort((a, b) => (a.location === b.location ? 0 : a.location === "fridge" ? -1 : 1));
  const recipes = eligible(s.profile, "main")
    .concat(eligible(s.profile, "breakfast").filter((r) => !r.daily))
    .map((r) => ({ key: r.key, name: r.name }));
  return (
    <FridgeView
      start={plan?.start ?? null}
      sessions={sessions}
      days={days}
      batches={batches}
      recipes={recipes.length ? recipes : RECIPES.map((r) => ({ key: r.key, name: r.name }))}
    />
  );
}

function Cupboard({ s }: { s: S }) {
  const freezing = freezeToday(s);
  const rows = cupboardRows(s).map((r) => ({
    ...r,
    freeze: (() => {
      const f = freezing.find((x) => x.item === r.item);
      return f ? { qty: f.qty, goodUntil: f.goodUntil, text: `${freezeText(f)}.` } : null;
    })(),
    goodUntil: r.goodUntil ? dayLabel(r.goodUntil, s.today) : null,
    thenUntil: r.thenUntil ? dayLabel(r.thenUntil, s.today) : null,
    keeping: (() => {
      const k = keepingNow(
        s.stock.find((x) => x.item === r.item),
        r.item,
        s.today,
      );
      return k ? { ...k, today: s.today, raw: INGREDIENTS.get(r.item)?.raw !== undefined } : null;
    })(),
  }));
  return <CupboardView rows={rows} />;
}
