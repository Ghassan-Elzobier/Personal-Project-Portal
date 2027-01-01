// The kitchen read aloud, for Claude's get_kitchen: what the next shop buys, what
// to use up, and what is left in the cupboard with how much of it the cooks and
// meals still to come will use. Built from the same functions as the Kitchen page,
// so the two never disagree. Pure, so it is tested; names and amounts only.

import { clock } from "../dates/week.ts";
import { INGREDIENTS, type Ingredient } from "./ingredients.ts";
import { recipe } from "./recipes.ts";
import {
  AISLES,
  amount,
  goodOn,
  isFrozen,
  listTotal,
  money,
  packLabel,
  freezeText,
  packsOf,
  pastItsDate,
  soonToUse,
  type ListLine,
  type Pack,
  type StockRow,
} from "./shopping.ts";
import { deliveryList, freezeToday, remainingNeeds, tripLists, weekView, type LifeState } from "./state.ts";

/** One ingredient as the Cupboard tab shows it. `goodUntil` is a date, YYYY-MM-DD. */
export type CupboardRow = {
  item: string;
  name: string;
  aisle: string;
  unit: Ingredient["unit"];
  staple: boolean;
  qty: number;
  amount: string | null;
  status: StockRow["status"];
  /** The soonest date of the packs still good (of those past it, when all are). */
  goodUntil: string | null;
  /** The next pack's date after that, when another pack still good has a later one. */
  thenUntil: string | null;
  /** How much is past its date, when some of it is still good too ("200 g"). */
  pastAmount: string | null;
  /** How much of it is in the freezer ("300 g"), when some is. */
  frozenAmount: string | null;
  soon: boolean;
  /** Past its date: no list, plan or cost counts it any more. */
  past: boolean;
  known: boolean;
};

/**
 * Every ingredient as the Cupboard tab lists it: past its date first, then use soon,
 * then by aisle and name. An item with packs of different dates shows how much is
 * still good, its soonest date and the next, and how much is past its date.
 */
export function cupboardRows(s: Pick<LifeState, "stock" | "today">): CupboardRow[] {
  const soon = new Set(soonToUse(s.stock, s.today).map((x) => x.item));
  const past = new Set(pastItsDate(s.stock, s.today).map((x) => x.item));
  return [...INGREDIENTS.values()]
    .map((i) => {
      const st = s.stock.find((x) => x.item === i.key);
      const packs = packsOf(st);
      const good = packs.filter((p) => goodOn(p, s.today));
      const gone = packs.filter((p) => !goodOn(p, s.today));
      const frozen = packs.filter((p) => isFrozen(i.key, p));
      const sum = (ps: Pack[]) => ps.reduce((t, p) => t + p.qty, 0);
      const shown = good.length ? good : packs;
      const dates = [...new Set(good.map((p) => p.goodUntil).filter((d): d is string => d !== null))];
      return {
        item: i.key,
        name: i.name,
        aisle: i.aisle,
        unit: i.unit,
        staple: Boolean(i.staple),
        qty: st?.qty ?? 0,
        amount: st && st.qty > 0 ? amount(i, packs.length ? sum(shown) : st.qty) : null,
        status: st?.status ?? null,
        goodUntil: good.length ? (dates[0] ?? null) : (st?.goodUntil ?? null),
        thenUntil: dates[1] ?? null,
        pastAmount: good.length && gone.length ? amount(i, sum(gone)) : null,
        frozenAmount: frozen.length ? amount(i, sum(frozen)) : null,
        soon: soon.has(i.key),
        past: past.has(i.key),
        known: Boolean(st),
      };
    })
    .sort(
      (a, b) =>
        Number(b.past) - Number(a.past) ||
        Number(b.soon) - Number(a.soon) ||
        AISLES.indexOf(a.aisle) - AISLES.indexOf(b.aisle) ||
        a.name.localeCompare(b.name),
    );
}

/** An In stock row as Claude reads it: still_to_use is null when nothing still to come uses it. */
type CupboardItem = {
  name: string;
  amount: string | null;
  good_until: string | null;
  /** The next pack's date, when there is another still good. */
  then_until?: string;
  /** How much is past its date, when some is still good too. */
  past_amount?: string;
  /** How much of it is in the freezer. */
  frozen_amount?: string;
  past_date?: true;
  use_soon?: true;
  still_to_use: { this_week: string | null; next_week: string | null };
  spare: boolean;
};

/** The Cupboard tab's "In stock" view: everything but staples with some left. */
export const inStock = (rows: CupboardRow[]) => rows.filter((r) => !r.staple && r.qty > 0);

/** A list's lines with something to buy, by aisle in shop order, as names, amounts and prices. */
function byAisle(lines: ListLine[]) {
  const buying = lines.filter((l) => l.packs > 0);
  return AISLES.map((aisle) => ({
    aisle,
    items: buying
      .filter((l) => l.item.aisle === aisle)
      .map((l) => ({
        name: l.item.name,
        ...(l.product ? { product: l.product.name } : {}),
        needed: amount(l.item, l.need),
        ...(l.have > 0 ? { already_have: amount(l.item, l.have) } : {}),
        packs: l.buys[0]?.packs ?? l.packs,
        pack: packLabel(l.packQty, l.packUnit),
        ...(l.buys.length > 1
          ? {
              also: l.buys.slice(1).map((b) => ({
                ...(b.product ? { product: b.product.name } : {}),
                packs: b.packs,
                pack: packLabel(b.packQty, b.packUnit),
              })),
            }
          : {}),
        price: `${l.priced === "estimate" ? "about " : ""}${money(l.pence)}`,
      })),
  })).filter((g) => g.items.length);
}

function totalOf(lines: ListLine[]) {
  const t = listTotal(lines);
  return {
    items: lines.filter((l) => l.packs > 0).length,
    packs: t.packs,
    total: money(t.pence),
    ...(t.estimated ? { total_is_estimate: true } : {}),
  };
}

/** How much the cooks and meals still to come in a meal week use of each ingredient, in its own unit. */
function stillToUse(s: LifeState, which: "this" | "next"): Map<string, number> | null {
  const v = weekView(s, which);
  if (!v.plan) return null;
  const out = new Map<string, number>();
  for (const n of remainingNeeds(s, v)) out.set(n.item, (out.get(n.item) ?? 0) + n.qty);
  return out;
}

/**
 * What get_kitchen answers for a meal week (`which`): its shop list or shops, what
 * to use soon, cooked food left, and the cupboard. `base` is the portal's address.
 */
export function kitchenRead(s: LifeState, which: "this" | "next", base: string) {
  const v = weekView(s, which);
  const kitchen = `${base}/life/kitchen${which === "next" ? "?week=next" : ""}`;
  const name = (item: string) => INGREDIENTS.get(item)?.name ?? item;

  let shop: Record<string, unknown>;
  const delivery = deliveryList(s, v);
  if (!v.plan) {
    shop = {
      message: `${which === "next" ? "Next" : "This"} meal week has no plan yet. Plan it on Meals first, and the shopping list builds itself.`,
      page: `${base}/life${which === "next" ? "?week=next" : ""}`,
    };
  } else if (delivery) {
    const sh = v.plan.shop;
    shop = {
      kind: "one delivery",
      day: delivery.day,
      ...(sh?.orderedOn ? { ordered_on: sh.orderedOn } : {}),
      ...(sh?.deliveredOn ? { delivered_on: sh.deliveredOn } : {}),
      ...totalOf(delivery.lines),
      aisles: byAisle(delivery.lines),
    };
  } else {
    const { open, done } = tripLists(s, v);
    shop = {
      kind: "shops",
      to_do: open.map((t) => ({
        shop_id: t.trip.id,
        day: t.trip.date,
        at: clock(t.trip.start),
        ...totalOf(t.lines),
        aisles: byAisle(t.lines),
        ...(t.notFound.length
          ? {
              not_found: t.notFound.map((n) => ({
                name: n.line.item.name,
                moved_to: open.find((o) => o.trip.id === n.to)?.trip.date ?? null,
              })),
            }
          : {}),
      })),
      done: done.map((t) => t.date),
      ...(open.length ? {} : { message: "Every shop this meal week is done." }),
    };
  }

  const rows = cupboardRows(s);
  const thisWeek = stillToUse(s, "this");
  const nextWeek = stillToUse(s, "next");
  const used = (uses: Map<string, number> | null, r: CupboardRow) => {
    const qty = uses?.get(r.item) ?? 0;
    const i = INGREDIENTS.get(r.item);
    return qty > 0 && i ? amount(i, qty) : null;
  };

  const freezing = freezeToday(s);
  return {
    week: which,
    week_starts: v.start,
    shop,
    use_soon: soonToUse(s.stock, s.today).map((x) => ({ name: name(x.item), good_until: x.goodUntil })),
    past_date: pastItsDate(s.stock, s.today).map((x) => ({ name: name(x.item), good_until: x.goodUntil })),
    ...(freezing.length ? { freeze_today: freezing.map((f) => freezeText(f)) } : {}),
    cooked_food: s.open
      .filter((b) => b.remaining > 0)
      .map((b) => ({
        batch: b.gid,
        recipe: recipe(b.recipe)?.name ?? b.recipe,
        portions_left: b.remaining,
        where: b.location,
      })),
    cupboard: {
      in_stock: inStock(rows).map((r): CupboardItem => {
        const now = used(thisWeek, r);
        const later = nextWeek ? used(nextWeek, r) : null;
        return {
          name: r.name,
          amount: r.amount,
          good_until: r.goodUntil,
          ...(r.thenUntil ? { then_until: r.thenUntil } : {}),
          ...(r.pastAmount ? { past_amount: r.pastAmount } : {}),
          ...(r.frozenAmount ? { frozen_amount: r.frozenAmount } : {}),
          ...(r.past && !r.pastAmount ? { past_date: true as const } : r.soon ? { use_soon: true as const } : {}),
          still_to_use: {
            this_week: thisWeek ? now : "not planned",
            next_week: nextWeek ? later : "not planned",
          },
          spare: now === null && later === null,
        };
      }),
      staples: rows
        .filter((r) => r.staple && r.status)
        .map((r) => ({ name: r.name, status: r.status === "have" ? "in" : r.status })),
    },
    page: kitchen,
  };
}
