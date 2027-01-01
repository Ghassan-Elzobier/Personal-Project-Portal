// From a meal week to a Sainsbury's basket, and back into the kitchen.
//
// Needs come from the week's cooks and daily meals at their portion sizes. What
// is already in the kitchen comes off, and the rest rounds up to whole packs of
// the product you picked (or a typical pack until you pick one). Fresh food that
// would pass its life before the cook it is for is marked to freeze on arrival.
// Cooking takes ingredients out of stock and puts portions in. Pure, so it is tested.

import { addDays } from "../dates/week.ts";
import { labelChecks, type FoodRules, type Tag } from "./allergens.ts";
import {
  fromGrams,
  INGREDIENTS,
  sainsburysSearch,
  toGrams,
  type Aisle,
  type Ingredient,
  type PackUnit,
} from "./ingredients.ts";
import { packProblem } from "./pack.ts";
import { cheapestMix } from "./pack-sizes.ts";
import type { Cook, DateBefore, DroppedBefore, FrozenOnArrival, Placement, WeekPlan } from "./planner.ts";
import { recipe, type Recipe } from "./recipes.ts";

export type Product = {
  item: string;
  url: string;
  name: string;
  packQty: number;
  packUnit: PackUnit;
  pence: number | null;
  /** Allergen tags you confirmed are absent from this product's label. */
  checked: Tag[];
};

export type StockRow = {
  item: string;
  /** In the ingredient's own unit. For a staple, a rough count from its last shop (0: not counted). */
  qty: number;
  /** For staples: what the list goes by (staples-count.ts turns a counted one low). */
  status: "have" | "low" | "out" | null;
  /** Fresh food: the last day it is good (with packs, the soonest pack's). */
  goodUntil: string | null;
  /**
   * Each pack in the kitchen with its own date, soonest first (undated last); `qty`
   * is their total. Left out, the row is one pack of `qty` good until `goodUntil`.
   */
  packs?: Pack[];
};

/** One pack in the kitchen (or what is left of it): how much, and the last day it is good. */
export type Pack = { qty: number; goodUntil: string | null };

/** Soonest date first, undated last. */
const byDate = (a: Pack, b: Pack) =>
  a.goodUntil === b.goodUntil ? 0 : !a.goodUntil ? 1 : !b.goodUntil ? -1 : a.goodUntil.localeCompare(b.goodUntil);

/** A row's packs with something in them, soonest first; a row with none listed is one pack. */
export function packsOf(row: Pick<StockRow, "qty" | "goodUntil" | "packs"> | undefined): Pack[] {
  if (!row) return [];
  const packs = row.packs ?? [{ qty: row.qty, goodUntil: row.goodUntil }];
  return packs.filter((p) => p.qty > 1e-9).sort(byDate);
}

/**
 * A row holding these packs: two with the same date are one, and its amount and date
 * are their total and the soonest. A row that listed no packs stays that way while
 * it holds at most one.
 */
export function withPacks(row: StockRow, packs: Pack[]): StockRow {
  const merged = new Map<string | null, number>();
  for (const p of packs) if (p.qty > 1e-9) merged.set(p.goodUntil, (merged.get(p.goodUntil) ?? 0) + p.qty);
  const kept = [...merged].map(([goodUntil, qty]) => ({ qty: cents(qty), goodUntil })).sort(byDate);
  const qty = cents(kept.reduce((t, p) => t + p.qty, 0));
  if (!row.packs && kept.length <= 1) return { ...row, qty, goodUntil: kept[0]?.goodUntil ?? row.goodUntil };
  return { ...row, qty, goodUntil: kept[0]?.goodUntil ?? null, packs: kept };
}

/** The row without its packs listed, to make a row of some of them. */
const unpacked = (row: StockRow): StockRow => ({
  item: row.item,
  qty: row.qty,
  status: row.status,
  goodUntil: row.goodUntil,
});

/** To the hundredth, as the kitchen keeps amounts. */
const cents = (x: number) => Math.round(x * 100) / 100;

/**
 * What of a row is still good on a day: its packs past their date no longer count.
 * Null when nothing is, unless it is a staple with a have, low or out to keep.
 */
export function goodPart(row: StockRow, date: string): StockRow | null {
  const packs = packsOf(row);
  const good = packs.filter((p) => goodOn(p, date));
  if (good.length === packs.length) return row;
  if (!good.length && row.status === null) return null;
  return withPacks(row, good);
}

/** The kitchen as it can be used on a day: what is past its date by then is left out. */
export function goodStock(stock: StockRow[], date: string): StockRow[] {
  return stock.flatMap((row) => goodPart(row, date) ?? []);
}

/** A row with `qty` taken off, from the pack that goes off first, then the next. */
export function minus(row: StockRow, qty: number): StockRow {
  let left = qty;
  const packs = packsOf(row).map((p) => {
    const take = Math.min(p.qty, Math.max(0, left));
    left -= take;
    return { ...p, qty: p.qty - take };
  });
  return withPacks(row, packs);
}

/** One use of an ingredient: the day, how much, and the dish it is for. */
/** One use of an ingredient: the day, how much, what for, and the minute it is cooked or eaten. */
export type Use = { date: string; qty: number; use: string; time?: number };

export type Need = {
  item: string;
  qty: number;
  firstUse: string;
  uses: string[];
  /** Each use on its own, in the order they were added. */
  at?: Use[];
};

/** Ingredients for one batch of a recipe at a portion count and size, with any extra meat its cook takes (`Cook.meat`). */
export function linesFor(
  r: Recipe,
  portions: number,
  scale: number,
  meat: Cook["meat"] = {},
): { item: string; qty: number }[] {
  const k = (portions / r.portions) * scale;
  return r.lines.map((l) => {
    const ing = INGREDIENTS.get(l.item);
    const qty = ing ? fromGrams(ing, toGrams(ing, l.qty, l.unit)) : l.qty;
    return { item: l.item, qty: qty * k * (meat[l.item] ?? 1) };
  });
}

/**
 * Everything the week's food still needs, by ingredient. Cooks already done and
 * meals already eaten have taken their share out of stock, so they are skipped;
 * so are daily meals on days gone by.
 */
export function weekNeeds(
  plan: WeekPlan,
  placements: Placement[],
  done: { cooked?: Set<string>; eaten?: Set<string>; from?: string } = {},
): Need[] {
  const out = new Map<string, Need>();
  const put = (item: string, qty: number, date: string, use: string, time: number) => {
    const n = out.get(item) ?? { item, qty: 0, firstUse: date, uses: [], at: [] };
    n.qty += qty;
    if (date < n.firstUse) n.firstUse = date;
    if (!n.uses.includes(use)) n.uses.push(use);
    n.at!.push({ date, qty, use, time });
    out.set(item, n);
  };
  for (const c of plan.cooks) {
    const r = recipe(c.recipe);
    if (!r || done.cooked?.has(c.id)) continue;
    for (const l of linesFor(r, c.portions, c.scale, c.meat)) put(l.item, l.qty, c.date, r.name, c.start);
  }
  for (const p of placements) {
    if ((p.source !== "daily" && p.source !== "fresh") || !p.recipe) continue;
    if (done.eaten?.has(p.id) || (done.from && p.date < done.from)) continue;
    const r = recipe(p.recipe);
    if (!r) continue;
    for (const l of linesFor(r, 1, p.scale)) put(l.item, l.qty, p.date, r.name, p.time);
  }
  return [...out.values()];
}

/** A use comes before a shop when it is on an earlier day, or that day before the shop starts. */
export function beforeShop(u: Use, shop: { date: string; start?: number }): boolean {
  if (u.date !== shop.date) return u.date < shop.date;
  return u.time !== undefined && shop.start !== undefined && u.time < shop.start;
}

/** Needs made from uses, each item once: what a list buys for those uses. */
export function needsOf(uses: { item: string; use: Use }[]): Need[] {
  const out = new Map<string, Need>();
  for (const { item, use: u } of uses) {
    const n = out.get(item) ?? { item, qty: 0, firstUse: u.date, uses: [], at: [] };
    n.qty += u.qty;
    if (u.date < n.firstUse) n.firstUse = u.date;
    if (!n.uses.includes(u.use)) n.uses.push(u.use);
    n.at!.push(u);
    out.set(item, n);
  }
  return [...out.values()];
}

/** Every use in some needs, with its item. */
export function usesOf(needs: Need[]): { item: string; use: Use }[] {
  return needs.flatMap((n) =>
    (n.at ?? [{ date: n.firstUse, qty: n.qty, use: n.uses[0] ?? "" }]).map((use) => ({ item: n.item, use })),
  );
}

/** Packs of one size to buy: the product (null: a typical pack), how many, and their pence. */
export type Buy = {
  product: Product | null;
  packs: number;
  packQty: number;
  packUnit: PackUnit;
  pence: number;
  link: string;
};

export type ListLine = {
  item: Ingredient;
  need: number;
  have: number;
  /** Packs to buy, of every size, 0 when the kitchen has enough. */
  packs: number;
  /** The size bought most of (or the one it would buy): `buys` has every size. */
  packQty: number;
  packUnit: PackUnit;
  /** Pence for all the packs, from your products' prices or the typical one. */
  pence: number;
  priced: "yours" | "estimate";
  /** What will be left over after the week, in the ingredient's unit. */
  spare: number;
  link: string;
  product: Product | null;
  /** Each size bought, the main one first; empty when nothing is. */
  buys: Buy[];
  /** Label checks not yet confirmed for a product it buys. */
  checks: Tag[];
  firstUse: string;
  freezeOnArrival: boolean;
  /**
   * Part of what is bought, frozen the day it arrives for a later use past its fridge
   * life, while earlier uses take the rest from the fridge (#319): mince for Sunday's
   * and Wednesday's cooks from a Saturday delivery. Unset when the whole line freezes.
   */
  freezePart?: { qty: number; for: string };
  uses: string[];
};

/** The pack a product holds, or the usual pack when it was saved in a unit the ingredient can't count in. */
function usablePack(item: Ingredient, product: Product | null | undefined): { qty: number; unit: PackUnit } {
  if (!product || packProblem(item, product.packQty, product.packUnit)) return item.pack;
  return { qty: product.packQty, unit: product.packUnit };
}

/** One size the list may buy: a saved product (null: the typical pack), its pack, and its price. */
export type PackOption = {
  product: Product | null;
  packQty: number;
  packUnit: PackUnit;
  /** One pack in the item's own unit. */
  perPack: number;
  pence: number;
  priced: boolean;
};

/**
 * The sizes an ingredient can be bought in: every product saved for it, biggest pack
 * first, or the typical pack when none is. With some priced, those without a price
 * are left out, as a guessed price can't be weighed against a real one.
 */
export function packOptions(item: Ingredient, products: Product[]): PackOption[] {
  const saved = products.filter((p) => p.item === item.key);
  const priced = saved.filter((p) => p.pence != null);
  const from = saved.length > 1 && priced.length ? priced : saved;
  if (!from.length) return [option(item, null)];
  return from
    .map((p) => option(item, p))
    .sort((a, b) => b.perPack - a.perPack || (a.product?.url ?? "").localeCompare(b.product?.url ?? ""));
}

function option(item: Ingredient, product: Product | null): PackOption {
  const { qty, unit } = usablePack(item, product);
  return {
    product,
    packQty: qty,
    packUnit: unit,
    perPack: packInItemUnit(item, qty, unit),
    pence: product?.pence ?? item.pack.pence,
    priced: product?.pence != null,
  };
}

/**
 * What a pack's rest left after the week is worth when weighing sizes: nothing for
 * food that freezes raw (it goes in the freezer on its last good day) or keeps for
 * weeks, else its share of what the packs cost.
 */
function restWaste(item: Ingredient, left: number, mix: { qty: number; pence: number }): number {
  if (item.staple || item.freezes || (item.keeps ?? Infinity) >= LONG_LIFE_DAYS || mix.qty <= 0) return 0;
  return (left * mix.pence) / mix.qty;
}

/**
 * The packs to buy for what the week is short of, from the sizes an item comes in:
 * the mix that costs least once what goes off is counted (`cheapestMix`). Food whose
 * opened rest goes off (`opensShort`) buys one size, pack per use as `openedPacks`
 * opens them; a staple buys one pack of the size cheapest by the gram. Each size
 * bought, the most packs first.
 */
export function choosePacks(
  item: Ingredient,
  options: PackOption[],
  short: number,
  uses: Use[] = [],
): { option: PackOption; packs: number }[] {
  if (!options.length) return [];
  if (item.staple) {
    const best = options.reduce((a, b) => (b.pence / b.perPack < a.pence / a.perPack - 1e-9 ? b : a));
    return [{ option: best, packs: 1 }];
  }
  if (opensShort(item) && uses.length) {
    let best: { option: PackOption; packs: number; cost: number } | null = null;
    for (const o of options) {
      const r = openedPacks(item, uses, o.perPack);
      const cost = r.packs * o.pence + ((r.wasted + r.rest) / o.perPack) * o.pence;
      if (!best || cost < best.cost - 1e-6) best = { option: o, packs: r.packs, cost };
    }
    return best && best.packs > 0 ? [{ option: best.option, packs: best.packs }] : [];
  }
  const mix = cheapestMix(options, short, (left, m) => restWaste(item, left, m), opensShort(item));
  return options
    .map((option, i) => ({ option, packs: mix.counts[i] }))
    .filter((b) => b.packs > 0)
    .sort((a, b) => b.packs - a.packs || options.indexOf(a.option) - options.indexOf(b.option));
}

/** The pence of the packs `choosePacks` would buy. */
export function packsPence(item: Ingredient, options: PackOption[], short: number, uses: Use[] = []): number {
  return choosePacks(item, options, short, uses).reduce((t, b) => t + b.packs * b.option.pence, 0);
}

/** What a line's packs hold together, in the item's own unit (none for a staple's). */
export function boughtQty(l: Pick<ListLine, "item" | "buys">): number {
  return l.buys.reduce((t, b) => t + b.packs * packInItemUnit(l.item, b.packQty, b.packUnit), 0);
}

/** Still good on a day: kept with no date, or a date on or after it. */
export function goodOn(row: Pick<StockRow, "goodUntil">, date: string): boolean {
  return !row.goodUntil || date <= row.goodUntil;
}

/** Food that freezes raw: a pack's rest can go in the freezer on its last good day. */
export function freezesRaw(item: string): boolean {
  return INGREDIENTS.get(item)?.freezes === true;
}

/**
 * A pack in the freezer: fresh food (it has a life in the fridge) kept with no date,
 * as a shop freezes it on arrival and a "Freeze it" tick leaves it.
 */
export function isFrozen(item: string, p: Pick<Pack, "goodUntil">): boolean {
  return p.goodUntil === null && INGREDIENTS.get(item)?.keeps !== undefined;
}

/** One pack as the catalogue's typical one, in the item's own unit. */
const typicalPack = (item: Ingredient) => packInItemUnit(item, item.pack.qty, item.pack.unit);

/**
 * What a cook or meal opens: of a pack's rest after it took some on a day (`p`, with
 * what is left in it), the part of a pack it opened, good until that day plus the
 * item's opened life (`opened` in ingredients.ts). Whole packs left stay unopened.
 * Null when nothing was opened, the item keeps as long opened, the pack is frozen, or
 * the pack's own date comes first: what is left is good until the sooner of the two.
 */
export function openedRest(item: string, p: Pack, on: string): Pack | null {
  const ing = INGREDIENTS.get(item);
  if (!ing || ing.opened === undefined || ing.staple || isFrozen(item, p)) return null;
  const per = typicalPack(ing);
  const part = cents(p.qty % per);
  if (part < 0.01 || per - part < 0.01) return null;
  const until = addDays(on, ing.opened);
  return p.goodUntil && p.goodUntil <= until ? null : { qty: part, goodUntil: until };
}

/**
 * Food whose opened rest goes off and can't wait in the freezer (passata, opened
 * tins, double cream): a later use past its opened life needs a pack of its own.
 */
export function opensShort(item: Ingredient): boolean {
  return item.opened !== undefined && !item.freezes && !item.staple;
}

/**
 * Packs to buy for these uses of food that `opensShort`: each use takes from the pack
 * opened before while it is still good, else opens new ones. Returns the packs, the
 * opened rest that goes off before a use could finish it (`wasted`), and what is left
 * open after the last use (`rest`).
 */
export function openedPacks(
  item: Ingredient,
  uses: Use[],
  perPack: number,
): { packs: number; wasted: number; rest: number } {
  let packs = 0;
  let wasted = 0;
  let open = 0;
  let until = "";
  for (const u of [...uses].sort((a, b) => a.date.localeCompare(b.date))) {
    if (open > 1e-9 && u.date > until) {
      wasted += open;
      open = 0;
    }
    const take = Math.min(open, u.qty);
    open -= take;
    const want = u.qty - take;
    if (want <= 1e-6) continue;
    const n = Math.max(1, Math.ceil(want / perPack - 0.02));
    packs += n;
    open = Math.max(0, n * perPack - want);
    until = addDays(u.date, item.opened ?? 0);
  }
  return { packs, wasted: cents(wasted), rest: cents(open) };
}

/**
 * The kitchen comes off a need first, oldest use first, from the pack that goes off
 * first among those still good on the day of each use, then from the freezer. Returns
 * what it covers, the uses left to buy for, what is left of the stock after them,
 * counted only while still good after the last use (food that goes off first is
 * waste, not spare), each pack's rest, and the uses that come out of the freezer.
 * The one rule every list, the planner and the next week use.
 *
 * With `shopFor` (a fresh week's split), food that freezes raw also serves a use after
 * its pack's date when the pack is still good on the day of the shop that would buy
 * for it: what is left goes in the freezer on its last good day (`freezeDue`), so
 * that shop doesn't buy another pack.
 *
 * A use that opens a pack leaves its rest good until the sooner of the pack's date
 * and the use's day plus the item's opened life (`openedRest`), so a later use past
 * that is bought for, and the rest left over is not spare.
 */
export function fromKitchen(
  n: Need,
  kept: StockRow | undefined,
  shopFor?: (u: Use) => string,
): { have: number; left: Use[]; over: number; rest: Pack[]; frozen: Use[] } {
  const rest = packsOf(kept).map((p) => ({ ...p }));
  const freezes = freezesRaw(n.item);
  let have = 0;
  const left: Use[] = [];
  const frozen: Use[] = [];
  const uses = [...(n.at ?? [{ date: n.firstUse, qty: n.qty, use: n.uses[0] ?? "" }])].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  for (const u of uses) {
    let want = u.qty;
    let cold = 0;
    const by = freezes && shopFor ? shopFor(u) : null;
    // Fresh packs still good on the day first, then what is in the freezer or will be.
    const fresh = (p: Pack) => goodOn(p, u.date) && !isFrozen(n.item, p);
    const cool = (p: Pack) => isFrozen(n.item, p) || (by !== null && goodOn(p, by));
    const opened: Pack[] = [];
    for (const takes of [fresh, (p: Pack) => !fresh(p) && cool(p)]) {
      for (const p of rest) {
        if (want <= 1e-9) break;
        if (!takes(p)) continue;
        const take = Math.min(p.qty, want);
        p.qty -= take;
        want -= take;
        have += take;
        if (takes !== fresh) cold += take;
        else if (take > 1e-9) opened.push(p);
      }
    }
    for (const p of opened) {
      const o = openedRest(n.item, p, u.date);
      if (!o) continue;
      p.qty -= o.qty;
      rest.push(o);
    }
    if (opened.length) rest.sort(byDate);
    if (cold > 1e-6) frozen.push({ ...u, qty: cold });
    if (want > 1e-6) left.push({ ...u, qty: want });
  }
  const last = uses[uses.length - 1]?.date ?? n.firstUse;
  const over = rest.filter((p) => goodOn(p, last)).reduce((t, p) => t + p.qty, 0);
  return { have, left, over, rest, frozen };
}

/**
 * The kitchen as a later week finds it: what these needs take comes off first, by the
 * same rule, pack by pack. Staples keep their have, low or out.
 */
export function kitchenAfter(stock: StockRow[], needs: Need[]): StockRow[] {
  const needOf = new Map(needs.map((n) => [n.item, n]));
  return stock.map((row) => {
    const n = needOf.get(row.item);
    if (!n || INGREDIENTS.get(row.item)?.staple) return row;
    const { have, rest } = fromKitchen(n, row);
    return row.packs ? withPacks(row, rest) : { ...row, qty: Math.max(0, row.qty - have) };
  });
}

/** Less than this share of a pack is not worth a freezer bag. */
const FREEZE_MIN = 0.05;

/** A pack to freeze today: how much, and the date it is good until (today). */
export type FreezeDue = { item: string; qty: number; goodUntil: string };

/**
 * What to freeze today: the rest of each pack of food that freezes raw whose last
 * good day is today, after the cooks and meals up to today have taken their share.
 * The FSA allows freezing up to midnight on the use-by. `stock` is the kitchen still
 * good today; `needs` what is still to cook and eat.
 */
export function freezeDue(stock: StockRow[], needs: Need[], today: string): FreezeDue[] {
  const out: FreezeDue[] = [];
  for (const row of stock) {
    const item = INGREDIENTS.get(row.item);
    if (!item?.freezes || item.staple) continue;
    if (!packsOf(row).some((p) => p.goodUntil === today)) continue;
    const n = needs.find((x) => x.item === row.item);
    const upToToday = (n?.at ?? []).filter((u) => u.date <= today);
    const { rest } = fromKitchen(
      needsOf(upToToday.map((use) => ({ item: row.item, use })))[0] ?? emptyNeed(row.item, today),
      row,
    );
    const qty = rest.filter((p) => p.goodUntil === today).reduce((t, p) => t + p.qty, 0);
    const perPack = packInItemUnit(item, item.pack.qty, item.pack.unit);
    if (qty >= perPack * FREEZE_MIN) out.push({ item: row.item, qty: cents(qty), goodUntil: today });
  }
  return out.sort((a, b) => a.item.localeCompare(b.item));
}

const emptyNeed = (item: string, date: string): Need => ({ item, qty: 0, firstUse: date, uses: [], at: [] });

/** "Freeze the 300 g of pork mince today": the item Today and the Kitchen show. */
export function freezeText(f: FreezeDue): string {
  const item = INGREDIENTS.get(f.item);
  if (!item) return "";
  const name = item.name.toLowerCase();
  return item.unit === "each"
    ? `Freeze the ${amount(item, f.qty)} ${name} today`
    : `Freeze the ${amount(item, f.qty)} of ${name} today`;
}

/** The changes a "Freeze it" tick makes: that amount off its dated pack, onto the item's frozen pack. */
export function freezeChanges(f: FreezeDue): StockChange[] {
  return [
    { item: f.item, qty: -f.qty, good_until: f.goodUntil },
    { item: f.item, qty: f.qty, good_until: null },
  ];
}

/** The uses that take food out of the freezer, each item once a day, for a defrost reminder the evening before. */
export function fromFreezer(
  stock: StockRow[],
  needs: Need[],
): { item: string; date: string; qty: number; uses: string[] }[] {
  const stockOf = new Map(stock.map((r) => [r.item, r]));
  const out = new Map<string, { item: string; date: string; qty: number; uses: string[] }>();
  for (const n of needs) {
    const row = stockOf.get(n.item);
    if (!row || INGREDIENTS.get(n.item)?.staple) continue;
    for (const u of fromKitchen(n, row).frozen) {
      const key = `${n.item}:${u.date}`;
      const at = out.get(key) ?? { item: n.item, date: u.date, qty: 0, uses: [] };
      at.qty += u.qty;
      if (!at.uses.includes(u.use)) at.uses.push(u.use);
      out.set(key, at);
    }
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.item.localeCompare(b.item));
}

/** Pack contents in the ingredient's own unit. */
export function packInItemUnit(item: Ingredient, packQty: number, packUnit: PackUnit): number {
  const pack = packProblem(item, packQty, packUnit) ? item.pack : { qty: packQty, unit: packUnit };
  if (pack.unit === item.unit) return pack.qty;
  return fromGrams(item, toGrams(item, pack.qty, pack.unit));
}

export function buildList(
  needs: Need[],
  stock: StockRow[],
  products: Product[],
  rules: FoodRules,
  deliveredOn: string | null,
): ListLine[] {
  const stockOf = new Map(stock.map((s) => [s.item, s]));
  const lines: ListLine[] = [];
  for (const n of needs) {
    const item = INGREDIENTS.get(n.item);
    if (!item) continue;
    const s = stockOf.get(n.item);
    const options = packOptions(item, products);
    let have: number;
    let chosen: { option: PackOption; packs: number }[];
    // What the kitchen still has after this need, while it is good after its last use.
    let over = 0;
    let unmet: Use[] = [];
    if (item.staple) {
      have = s?.status === "have" ? n.qty : 0;
      chosen = s?.status === "have" ? [] : choosePacks(item, options, 1);
    } else {
      let left: Use[];
      ({ have, over, left } = fromKitchen(n, s));
      unmet = left;
      const short = n.qty - have;
      // A use past the opened life of the pack before it opens a pack of its own.
      chosen =
        opensShort(item) && left.length
          ? choosePacks(item, options, short, left)
          : short > 0
            ? choosePacks(item, options, short)
            : [];
    }
    const buys: Buy[] = chosen.map((b) => ({
      product: b.option.product,
      packs: b.packs,
      packQty: b.option.packQty,
      packUnit: b.option.packUnit,
      pence: b.packs * b.option.pence,
      link: b.option.product?.url ?? sainsburysSearch(item.search),
    }));
    const main = chosen[0]?.option ?? options[0];
    const packs = buys.reduce((t, b) => t + b.packs, 0);
    const bought = item.staple ? 0 : chosen.reduce((t, b) => t + b.packs * b.option.perPack, 0);
    const keepsDays = item.keeps ?? Infinity;
    const labelled = chosen.length ? chosen.map((b) => b.option.product) : [main.product];
    const freezeOnArrival = Boolean(
      packs > 0 &&
      deliveredOn &&
      item.storage === "fridge" &&
      item.freezes &&
      dayGap(deliveredOn, n.firstUse) > keepsDays,
    );
    const freezePart =
      packs > 0 && deliveredOn && item.storage === "fridge" && item.freezes && !freezeOnArrival
        ? partToFreeze(unmet, deliveredOn, keepsDays, bought, main.perPack)
        : null;
    lines.push({
      item,
      need: n.qty,
      have,
      packs,
      packQty: main.packQty,
      packUnit: main.packUnit,
      pence: buys.reduce((t, b) => t + b.pence, 0),
      priced: (chosen.length ? chosen.every((b) => b.option.priced) : main.priced) ? "yours" : "estimate",
      spare: item.staple ? 0 : Math.max(0, have + bought - n.qty) + over,
      link: main.product?.url ?? sainsburysSearch(item.search),
      product: main.product,
      buys,
      checks: labelChecks(rules, item.watch, item.compound).filter((t) =>
        labelled.some((p) => !p?.checked.includes(t)),
      ),
      firstUse: n.firstUse,
      freezeOnArrival,
      ...(freezePart ? { freezePart } : {}),
      uses: n.uses,
    });
  }
  return lines.sort(
    (a, b) => AISLES.indexOf(a.item.aisle) - AISLES.indexOf(b.item.aisle) || a.item.name.localeCompare(b.item.name),
  );
}

/**
 * Of what a shop buys, the part for uses past its fridge life counted from the shop
 * (`unmet`: the uses the kitchen can't cover), to freeze on arrival; null when none
 * is, or it is too little to bag.
 */
export function partToFreeze(
  unmet: Use[],
  deliveredOn: string,
  keepsDays: number,
  bought: number,
  perPack: number,
): { qty: number; for: string } | null {
  const late = unmet.filter((u) => dayGap(deliveredOn, u.date) > keepsDays);
  const qty = Math.min(
    bought,
    late.reduce((t, u) => t + u.qty, 0),
  );
  if (!late.length || qty <= FREEZE_MIN * perPack) return null;
  return { qty: Math.round(qty * 100) / 100, for: late.map((u) => u.date).sort()[0] };
}

/** Food that keeps this long is bought on the first shop, so later shops stay small. */
const LONG_LIFE_DAYS = 14;

export type TripNeeds = {
  id: string;
  date: string;
  needs: Need[];
  /** Items wanted before this shop happens: use what's in, or shop sooner. */
  early: string[];
};

/**
 * A fresh week's shopping split across its shops, so each buys only what the days
 * until the next one need. In order:
 *
 * - The kitchen comes off first, oldest use first, while the stock is in date.
 * - Each remaining use goes to the last shop on or before its day.
 * - It moves to an earlier shop when a pack bought then keeps until the later use
 *   and that saves a pack (peppers for Monday and Friday: one pack on Sunday), and
 *   always for food that keeps for weeks (onions, pasta, tins).
 * - Staples go on the first shop; `buildList` buys them only when low or out.
 *
 * "Before" counts the time of day: breakfast at 6 comes before a shop at 10 that day.
 * A use earlier on the first shop's own day isn't bought at all (you eat it before you
 * shop); one on an earlier day goes on the first shop, flagged as early. Pure, so it is tested.
 */
export function splitTrips(
  needs: Need[],
  trips: { id: string; date: string; start?: number }[],
  stock: StockRow[],
  products: Product[],
): { trips: TripNeeds[]; covered: string[] } {
  const sorted = [...trips].sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? 0) - (b.start ?? 0));
  const out: TripNeeds[] = sorted.map((t) => ({ id: t.id, date: t.date, needs: [], early: [] }));
  const covered: string[] = [];
  if (!out.length) return { trips: out, covered };
  const stockOf = new Map(stock.map((x) => [x.item, x]));
  /** The last shop before a use (by day and time), or the first shop for one before them all. */
  const tripFor = (u: Use) => sorted.reduce((at, t, i) => (!beforeShop(u, t) ? i : at), 0);
  const beforeAll = (u: Use) => beforeShop(u, sorted[0]);

  for (const n of needs) {
    const item = INGREDIENTS.get(n.item);
    if (!item) continue;
    if (item.staple) {
      out[0].needs.push(n);
      continue;
    }
    // Uses earlier on the first shop's own day come before it: no shop can buy for them.
    // Food that freezes and is still good on the day of the shop that would buy for a
    // use goes in the freezer instead of being bought again.
    const shopDay = (u: Use) => sorted[tripFor(u)].date;
    const left = fromKitchen(n, stockOf.get(n.item), shopDay).left.filter(
      (u) => !(u.date === sorted[0].date && beforeAll(u)),
    );
    if (!left.length) {
      covered.push(n.item);
      continue;
    }
    // What the packs for some uses cost, in the sizes the list would choose for them.
    const options = packOptions(item, products);
    const cost = (us: Use[]) =>
      packsPence(
        item,
        options,
        us.reduce((t, u) => t + u.qty, 0),
        us,
      );
    const keeps = item.keeps ?? Infinity;

    const groups: { trip: number; uses: Use[] }[] = [];
    for (const u of left) {
      const t = tripFor(u);
      const g = groups[groups.length - 1];
      if (g && g.trip === t) g.uses.push(u);
      else groups.push({ trip: t, uses: [u] });
    }
    const merged: typeof groups = [];
    for (const g of groups) {
      const a = merged[merged.length - 1];
      if (a) {
        // Food that freezes raw keeps for a later use: its rest goes in the freezer on its last good day.
        const inDate = item.freezes || dayGap(out[a.trip].date, g.uses[g.uses.length - 1].date) <= keeps;
        const saves = cost([...a.uses, ...g.uses]) < cost(a.uses) + cost(g.uses) - 1e-6;
        if (inDate && (saves || keeps >= LONG_LIFE_DAYS)) {
          a.uses.push(...g.uses);
          continue;
        }
      }
      merged.push({ trip: g.trip, uses: [...g.uses] });
    }
    // Food that keeps for weeks moves to the first shop, so the later ones stay small.
    const head = merged[0];
    if (keeps >= LONG_LIFE_DAYS && head.trip > 0 && dayGap(out[0].date, head.uses[head.uses.length - 1].date) <= keeps)
      head.trip = 0;
    for (const g of merged) {
      const t = out[g.trip];
      t.needs.push({
        item: n.item,
        qty: g.uses.reduce((sum, u) => sum + u.qty, 0),
        firstUse: g.uses[0].date,
        uses: [...new Set(g.uses.map((u) => u.use))],
        at: g.uses,
      });
      if (g.uses[0].date < t.date) t.early.push(n.item);
    }
  }
  return { trips: out, covered };
}

/**
 * Items a shop didn't have move to the next shop's list, merged with anything it
 * buys of the same, and flagged early when they're wanted before it. With no shop
 * after, they stay with nowhere to go (`to: null`), for a top-up. In date order, so
 * an item missing twice moves twice. Pure, so it is tested.
 */
export function carryMissing(
  trips: TripNeeds[],
  missing: Record<string, string[]>,
): { trips: TripNeeds[]; moved: { from: string; to: string | null; need: Need }[] } {
  const out = trips.map((t) => ({ ...t, needs: [...t.needs], early: [...t.early] }));
  const moved: { from: string; to: string | null; need: Need }[] = [];
  out.forEach((t, i) => {
    const gone = new Set(missing[t.id] ?? []);
    if (!gone.size) return;
    const next = out[i + 1];
    for (const n of t.needs.filter((x) => gone.has(x.item))) {
      t.needs = t.needs.filter((x) => x !== n);
      t.early = t.early.filter((x) => x !== n.item);
      moved.push({ from: t.id, to: next?.id ?? null, need: n });
      if (!next) continue;
      const there = next.needs.find((x) => x.item === n.item);
      if (there) {
        there.qty += n.qty;
        there.firstUse = n.firstUse < there.firstUse ? n.firstUse : there.firstUse;
        there.uses = [...new Set([...there.uses, ...n.uses])];
        there.at = [...(n.at ?? []), ...(there.at ?? [])];
      } else next.needs.push({ ...n });
      if (n.firstUse < next.date && !next.early.includes(n.item)) next.early.push(n.item);
    }
  });
  return { trips: out, moved };
}

export const AISLES: Aisle[] = [
  "Fruit & veg",
  "Meat & fish",
  "Dairy",
  "Bakery",
  "Pasta, rice & grains",
  "Tins & jars",
  "Sauces & oils",
  "Herbs & spices",
  "Baking",
  "Frozen",
  "Supplements",
];

function dayGap(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/**
 * What the shop costs, split into the week's food and the cupboard: staples
 * (spices, oil, flour, protein powder) last for weeks, so they are a stock-up,
 * not part of what a week of eating costs.
 */
export function listTotal(lines: ListLine[]): {
  pence: number;
  estimated: boolean;
  packs: number;
  food: number;
  cupboard: number;
} {
  const buying = lines.filter((l) => l.packs > 0);
  const cupboard = buying.filter((l) => l.item.staple).reduce((s, l) => s + l.pence, 0);
  const pence = buying.reduce((s, l) => s + l.pence, 0);
  return {
    pence,
    estimated: buying.some((l) => l.priced === "estimate"),
    packs: buying.reduce((s, l) => s + l.packs, 0),
    food: pence - cupboard,
    cupboard,
  };
}

/** Stock changes when a delivery's ticked lines arrive. */
export function delivery(
  lines: ListLine[],
  got: string[],
  deliveredOn: string,
): { item: string; add: number; status: "have" | null; goodUntil: string | null; frozen?: number }[] {
  return lines
    .filter((l) => l.packs > 0 && got.includes(l.item.key))
    .map((l) => {
      const add = l.item.staple ? 0 : boughtQty(l);
      // Part of it frozen on arrival for a later use (`freezePart`): of `add`, that part goes in with no date.
      const frozen = l.freezePart && !l.freezeOnArrival ? Math.min(add, l.freezePart.qty) : 0;
      return {
        item: l.item.key,
        add,
        status: l.item.staple ? ("have" as const) : null,
        // All of it frozen (the kitchen covers the early uses): one pack with no date.
        goodUntil:
          l.item.keeps && !l.freezeOnArrival && !(frozen > 0 && frozen >= add)
            ? addDays(deliveredOn, l.item.keeps)
            : null,
        ...(frozen > 0 && frozen < add ? { frozen } : {}),
      };
    });
}

/**
 * What Undo needs to put the kitchen back as it was before a shop: the amounts the
 * shop added (with the pack's date, when it has one, so Undo takes it from that pack
 * alone), and each cupboard staple's status before it was marked "have".
 */
/** A shop's change as the packs it lands: the frozen part, when there is one, with no date. */
function landed(c: {
  add: number;
  goodUntil?: string | null;
  frozen?: number;
}): { qty: number; goodUntil?: string | null }[] {
  const dated = "goodUntil" in c ? { goodUntil: c.goodUntil ?? null } : {};
  if (!c.frozen) return [{ qty: c.add, ...dated }];
  return [
    { qty: Math.round((c.add - c.frozen) * 100) / 100, ...dated },
    { qty: c.frozen, goodUntil: null },
  ];
}

export function undoOf(
  changes: { item: string; add: number; status: "have" | null; goodUntil?: string | null; frozen?: number }[],
  stock: StockRow[],
): {
  added: { item: string; qty: number; goodUntil?: string | null }[];
  restore: { item: string; status: StockRow["status"] }[];
} {
  const before = (item: string) => stock.find((s) => s.item === item)?.status ?? null;
  return {
    added: changes.filter((c) => c.add > 0).flatMap((c) => landed(c).map((p) => ({ item: c.item, ...p }))),
    restore: changes
      .filter((c) => c.status && before(c.item) !== c.status)
      .map((c) => ({ item: c.item, status: before(c.item) })),
  };
}

/**
 * One change to the kitchen, as `life_stock` takes it. With `good_until` (null: the
 * undated pack) it acts on that pack alone; without, on the item as a whole
 * (supabase/migrations/20261206123000_life_kitchen_packs.sql).
 */
export type StockChange = { item: string; qty?: number; status?: StockRow["status"]; good_until?: string | null };

/**
 * How a shop lands in the kitchen: each pack bought goes in beside what is already
 * there, with its own use-by, and each staple is marked "have". A pack of the same
 * food already past its date is binned (taken out, that pack alone), as the fresh one
 * replaces it; a pack still good keeps its own date. Also returns what Undo needs:
 * the packs binned, to put back as they were.
 */
export function landShop(
  changes: { item: string; add: number; status: "have" | null; goodUntil: string | null; frozen?: number }[],
  stock: StockRow[],
  on: string,
): { add: StockChange[]; dropped: DroppedBefore[] } {
  const dropped = changes
    .filter((c) => c.add > 0)
    .flatMap((c) =>
      packsOf(stock.find((r) => r.item === c.item))
        .filter((p) => !goodOn(p, on))
        .map((p) => ({ item: c.item, qty: p.qty, goodUntil: p.goodUntil })),
    );
  return {
    add: [
      ...dropped.map((d) => ({ item: d.item, qty: -d.qty, good_until: d.goodUntil })),
      ...changes.flatMap((c): StockChange[] =>
        c.frozen
          ? landed(c).map((p) => ({ item: c.item, qty: p.qty, good_until: p.goodUntil ?? null }))
          : [
              {
                item: c.item,
                ...(c.add > 0 ? { qty: c.add, good_until: c.goodUntil } : {}),
                ...(c.status ? { status: c.status } : {}),
              },
            ],
      ),
    ],
    dropped,
  };
}

/** Fresh food a shop put straight in the freezer, with the day it is first wanted, for a defrost reminder. */
export function frozenOnArrival(lines: ListLine[], got: string[]): FrozenOnArrival[] {
  return lines
    .filter((l) => (l.freezeOnArrival || l.freezePart) && l.packs > 0 && got.includes(l.item.key))
    .map((l) => ({ item: l.item.key, for: l.freezeOnArrival ? l.firstUse : l.freezePart!.for }));
}

/**
 * What takes a shop back exactly: each pack's amount off that pack, staples' have, low
 * or out back, and the packs past their date it binned back with their own dates. A
 * shop landed before packs kept their own dates (one amount per item) also recorded
 * the use-bys it moved: those go back before the binned food.
 */
export function undoShop(r: {
  added?: { item: string; qty: number; goodUntil?: string | null }[];
  restore?: { item: string; status: StockRow["status"] }[];
  dropped?: DroppedBefore[];
  dates?: DateBefore[];
}): StockChange[] {
  return [
    ...(r.added ?? []).map((c) => ({
      item: c.item,
      qty: -c.qty,
      ...("goodUntil" in c ? { good_until: c.goodUntil ?? null } : {}),
    })),
    ...(r.restore ?? []).map((x) => ({ item: x.item, status: x.status })),
    ...(r.dates ?? []).map((d) => ({ item: d.item, good_until: d.goodUntil })),
    ...(r.dropped ?? []).map((d) => ({ item: d.item, qty: d.qty, good_until: d.goodUntil })),
  ];
}

/**
 * The changes that leave `qty` of an item in the kitchen, typed in the Cupboard, with
 * every pack keeping its own date: less comes off the pack that goes off first (one
 * past its date before all), more goes on the pack that keeps longest. As `add`
 * changes, each naming its pack.
 */
export function leftChanges(row: StockRow | undefined, item: string, qty: number): StockChange[] {
  const packs = packsOf(row);
  const total = packs.reduce((t, p) => t + p.qty, 0);
  if (qty > total + 1e-9)
    return [{ item, qty: cents(qty - total), good_until: packs[packs.length - 1]?.goodUntil ?? null }];
  let off = total - Math.max(0, qty);
  const out: StockChange[] = [];
  for (const p of packs) {
    if (off <= 1e-9) break;
    const take = Math.min(p.qty, off);
    off -= take;
    out.push({ item, qty: -cents(take), good_until: p.goodUntil });
  }
  return out;
}

/**
 * Where unticking a meal puts its food back: on the pack that keeps longest among
 * those still good today, else the one that kept longest. With no pack left, food
 * that goes off counts for today only, so it is never kept on the books for ever.
 */
export function putBackFood(food: { item: string; qty: number }[], stock: StockRow[], today: string): StockChange[] {
  return food.map((f) => {
    const packs = packsOf(stock.find((r) => r.item === f.item));
    const good = packs.filter((p) => goodOn(p, today));
    const to = good[good.length - 1] ?? packs[packs.length - 1];
    const keeps = INGREDIENTS.get(f.item)?.keeps;
    return { item: f.item, qty: f.qty, good_until: to ? to.goodUntil : keeps !== undefined ? today : null };
  });
}

/** What a cook takes out of the kitchen, staples aside: `stapleUse` (staples-count.ts) counts those. */
export function cookUse(
  r: Recipe,
  portions: number,
  scale: number,
  meat?: Cook["meat"],
): { item: string; qty: number }[] {
  const merged = new Map<string, number>();
  for (const l of linesFor(r, portions, scale, meat)) {
    if (INGREDIENTS.get(l.item)?.staple) continue;
    merged.set(l.item, (merged.get(l.item) ?? 0) + l.qty);
  }
  return [...merged].map(([item, qty]) => ({ item, qty: Math.round(qty * 10) / 10 }));
}

/**
 * When a line's spare goes off: a new pack's life from the day it is bought, or the
 * kitchen's own date when nothing is bought. Null when it keeps past next week (long
 * life, or frozen on arrival), so next week's plan and list count it.
 */
export function spareUntil(l: ListLine, kept: StockRow | undefined, boughtOn: string): string | null {
  if (l.spare <= 0 || l.item.staple || l.freezeOnArrival) return null;
  if (l.packs === 0) {
    // What is left over is in the packs that go off last.
    let rest = 0;
    let until: string | null = null;
    for (const p of packsOf(kept).reverse()) {
      rest += p.qty;
      until = p.goodUntil;
      if (rest >= l.spare - 1e-6) break;
    }
    return until;
  }
  const keeps = l.item.keeps;
  return keeps !== undefined && keeps < LONG_LIFE_DAYS ? addDays(boughtOn, keeps) : null;
}

/**
 * Fresh food past its date, each item once with how much is past and the latest such
 * date: none of it counts any more, and the Cupboard says so.
 */
export function pastItsDate(stock: StockRow[], today: string): StockRow[] {
  return stock.flatMap((s) => {
    const past = packsOf(s).filter((p) => !goodOn(p, today));
    if (!past.length) return [];
    return [{ ...withPacks(unpacked(s), past), goodUntil: past[past.length - 1].goodUntil }];
  });
}

/** Fresh food close to its date and still good, each item once with how much and its soonest date, soonest first. */
export function soonToUse(stock: StockRow[], today: string, withinDays = 2): StockRow[] {
  return stock
    .flatMap((s) => {
      const soon = packsOf(s).filter(
        (p) => p.goodUntil && goodOn(p, today) && dayGap(today, p.goodUntil) <= withinDays,
      );
      return soon.length ? [withPacks(unpacked(s), soon)] : [];
    })
    .sort((a, b) => (a.goodUntil ?? "").localeCompare(b.goodUntil ?? ""));
}

/** "1.2 kg", "3", "250 ml": a quantity for people. */
export function amount(item: Ingredient, qty: number): string {
  if (item.unit === "each") {
    const n = Math.round(qty * 2) / 2;
    return `${n % 1 === 0 ? n : n.toFixed(1)}`;
  }
  const unit = item.unit;
  if (qty >= 1000) return `${(Math.round(qty / 100) / 10).toString()} ${unit === "g" ? "kg" : "l"}`;
  if (qty >= 100) return `${Math.round(qty / 10) * 10} ${unit}`;
  if (qty >= 10) return `${Math.round(qty / 5) * 5} ${unit}`;
  return `${Math.max(1, Math.round(qty))} ${unit}`;
}

export function packLabel(qty: number, unit: PackUnit): string {
  if (unit === "each") return `${qty}`;
  if (unit === "bulb") return `${qty} ${qty === 1 ? "bulb" : "bulbs"}`;
  if (qty >= 1000 && qty % 100 === 0) return `${qty / 1000} ${unit === "g" ? "kg" : "l"}`;
  return `${qty} ${unit}`;
}

/** Pence as "£4.25". */
export function money(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}
