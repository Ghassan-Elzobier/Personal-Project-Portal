// Meal combinations that buy nothing extra: the week's mains are chosen as a set,
// so dishes share packs and little is left over to go off.
//
// A week scores what the menu likes (its rank of each dish, with cuisines and meats
// spread out) less what it costs: the packs to buy after what's in the kitchen, plus
// fresh food left over that would go off before another week can use it. Long-life
// leftovers stay in the cupboard and cost nothing more. Small weeks are searched in
// full; bigger ones start from the menu's own picks and swap one dish at a time while
// the week gets better. The best few are then costed exactly, the way the shopping
// list will be, and a dish whose pack would be part-used grows by up to 15% to finish
// it. Same inputs, same week. Pure, so it is tested.

import type { FoodRules } from "./allergens.ts";
import { INGREDIENTS, type Ingredient } from "./ingredients.ts";
import { portionMacros } from "./nutrition.ts";
import {
  assign,
  cookScale,
  lastFeedsUntil,
  sizeCooks,
  type Cook,
  type Placement,
  type Routine,
  type StockBatch,
  type WeekPlan,
} from "./planner.ts";
import { mainProtein, recipe, type Recipe } from "./recipes.ts";
import { cheapestMix, type PackSize } from "./pack-sizes.ts";
import {
  boughtQty,
  buildList,
  fromKitchen,
  goodStock,
  isFrozen,
  linesFor,
  money,
  openedPacks,
  opensShort,
  packInItemUnit,
  packOptions,
  packsOf,
  splitTrips,
  weekNeeds,
  type Product,
  type StockRow,
} from "./shopping.ts";
import type { Ranked } from "./suggest.ts";

// ------------------------------------------------------------------ the search

/** An ingredient as the shop sells it, and what the kitchen has of it. */
export type ComboItem = {
  key: string;
  /** One pack, in the unit dishes count in. */
  perPack: number;
  /** Pence for one pack. */
  pence: number;
  /** In the kitchen now. */
  have: number;
  /** A cupboard staple: one pack when it is out, never counted by the gram. */
  staple?: "in" | "out";
  /** Left over, it goes off before another week can use it. */
  perishable: boolean;
  /**
   * Keeps for weeks unopened but not once opened (passata, an opened tin): of what is
   * left over, only the opened pack's rest goes off, never a whole pack.
   */
  openedOnly?: boolean;
  /** Of `have`, what is in the freezer: used last, and kept when left over, so never waste. */
  frozen?: number;
  /**
   * Every size the shop sells it in, when more than one: packs are then the mix the
   * list would buy (`cheapestMix`), not `perPack` alone.
   */
  sizes?: PackSize[];
  /** Food that freezes raw: weighing sizes, a pack's rest goes in the freezer, so it costs nothing. */
  freezes?: boolean;
  /** Its opened rest goes off: the list buys one size of it, not a mix. */
  oneSize?: boolean;
  /**
   * Uses past its fridge life, counted from a batch week's one delivery, of food that
   * can't be frozen on arrival: bought with the rest (the item's own entry counts the
   * packs), it goes off before they come, so all of it is waste.
   */
  spoils?: boolean;
};

/** A dish that could fill one place in the week, and what it would use there. */
export type ComboDish = {
  key: string;
  score: number;
  cuisine: string;
  protein: string;
  explore: boolean;
  uses: { item: number; qty: number }[];
};

export type ComboProblem = {
  items: ComboItem[];
  /** What the rest of the week needs (breakfasts, shakes, weekend dinners), by item. */
  base: number[];
  /** The week's places in session order, and the dishes that may fill each. */
  places: { session: number; dishes: ComboDish[] }[];
  /** Points a pound is worth, against the menu's points for what you like. */
  perPound: number;
  /** Points each line on the list costs: fewer things to find, fewer aisles to wander. */
  perItem: number;
};

export type ComboCost = { pence: number; waste: number; items: number };
/** A week: the dish in each place (an index into that place's dishes), and how it scores. */
export type ComboChoice = ComboCost & { picks: number[]; score: number };

/** A dish's ingredients bought and left over, and the score so far, kept as dishes come and go. */
class Basket {
  readonly q: Float64Array;
  private readonly pc: Float64Array;
  private readonly wc: Float64Array;
  private readonly bc: Uint8Array;
  pence = 0;
  waste = 0;
  items = 0;
  liked = 0;
  explore = 0;
  private readonly cuisines = new Map<string, number>();
  private readonly proteins = new Map<string, number>();
  private readonly p: ComboProblem;

  constructor(p: ComboProblem) {
    this.p = p;
    const n = p.items.length;
    this.q = new Float64Array(n);
    this.pc = new Float64Array(n);
    this.wc = new Float64Array(n);
    this.bc = new Uint8Array(n);
    for (let i = 0; i < n; i++) this.set(i, p.base[i] ?? 0);
  }

  // The search's inner loop: itemCost's arithmetic, without making an object each time.
  private set(i: number, q: number) {
    const it = this.p.items[i];
    this.pence -= this.pc[i];
    this.waste -= this.wc[i];
    this.items -= this.bc[i];
    this.q[i] = q;
    let pence = 0;
    let waste = 0;
    let buy = 0;
    if (it.spoils) {
      waste = spoiled(it, q);
    } else if (it.staple) {
      if (q > 1e-9 && it.staple === "out") {
        pence = it.pence;
        buy = 1;
      }
    } else {
      const b = packsFor(it, q - it.have);
      pence = b.pence;
      buy = b.packs > 0 ? 1 : 0;
      waste = wasteOf(it, it.have + b.qty - q, b.price);
    }
    this.pc[i] = pence;
    this.wc[i] = waste;
    this.bc[i] = buy;
    this.pence += pence;
    this.waste += waste;
    this.items += buy;
  }

  add(d: ComboDish) {
    for (const u of d.uses) this.set(u.item, this.q[u.item] + u.qty);
    const c = this.cuisines.get(d.cuisine) ?? 0;
    const m = this.proteins.get(d.protein) ?? 0;
    this.liked += d.score - 2 * c - 1.5 * m;
    this.cuisines.set(d.cuisine, c + 1);
    this.proteins.set(d.protein, m + 1);
    if (d.explore) this.explore++;
  }

  remove(d: ComboDish) {
    const c = this.cuisines.get(d.cuisine)! - 1;
    const m = this.proteins.get(d.protein)! - 1;
    this.cuisines.set(d.cuisine, c);
    this.proteins.set(d.protein, m);
    this.liked -= d.score - 2 * c - 1.5 * m;
    if (d.explore) this.explore--;
    for (const u of d.uses) this.set(u.item, Math.max(0, this.q[u.item] - u.qty));
  }

  score(): number {
    return this.liked - (this.p.perPound * (this.pence + this.waste)) / 100 - this.p.perItem * this.items;
  }

  /** At most one dish to explore, and no more than `most` of a cuisine or a main meat. */
  fits(d: ComboDish, most: number): boolean {
    if (d.explore && this.explore >= 1) return false;
    return (this.cuisines.get(d.cuisine) ?? 0) < most && (this.proteins.get(d.protein) ?? 0) < most;
  }
}

/** One ingredient's packs and leftover value at a quantity the week needs. */
export function itemCost(it: ComboItem, q: number): { pence: number; waste: number; buy: boolean } {
  if (it.spoils) return { pence: 0, waste: spoiled(it, q), buy: false };
  if (it.staple) return q > 1e-9 && it.staple === "out" ? { pence: it.pence, waste: 0, buy: true } : NOTHING;
  const b = packsFor(it, q - it.have);
  return {
    pence: b.pence,
    waste: wasteOf(it, it.have + b.qty - q, b.price),
    buy: b.packs > 0,
  };
}

type Bought = { pence: number; qty: number; packs: number; price: PackSize };
const boughtCache = new WeakMap<ComboItem, Map<number, Bought>>();

/**
 * The packs bought for what the kitchen is short of. As the list rounds: a pack that
 * falls 2% short still does. With more than one size, the list's own choice: the
 * cheapest once what goes off is counted (a rest that freezes goes off never), a mix
 * of sizes unless its opened rest goes off. `price` is what a leftover is worth a pack.
 */
function packsFor(it: ComboItem, short: number): Bought {
  if (!(short > 1e-9)) return { pence: 0, qty: 0, packs: 0, price: it };
  if (!it.sizes) {
    const packs = Math.max(1, Math.ceil(short / it.perPack - 0.02));
    return { pence: packs * it.pence, qty: packs * it.perPack, packs, price: it };
  }
  // The search asks the same few amounts again and again.
  const key = Math.round(short * 1000);
  let cache = boughtCache.get(it);
  if (!cache) boughtCache.set(it, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) return hit;
  let b: Bought;
  if (it.oneSize) {
    let best: (Bought & { cost: number }) | null = null;
    for (const size of it.sizes) {
      const packs = Math.max(1, Math.ceil(short / size.perPack - 0.02));
      const qty = packs * size.perPack;
      const cost = packs * size.pence + wasteOf(it, it.have + qty - (it.have + short), size);
      if (!best || cost < best.cost - 1e-6) best = { pence: packs * size.pence, qty, packs, price: size, cost };
    }
    b = { pence: best!.pence, qty: best!.qty, packs: best!.packs, price: best!.price };
  } else {
    const mix = cheapestMix(it.sizes, short, (left, m) =>
      it.freezes || !it.perishable || m.qty <= 0 ? 0 : (left * m.pence) / m.qty,
    );
    b = { pence: mix.pence, qty: mix.qty, packs: mix.packs, price: { perPack: mix.qty, pence: mix.pence } };
  }
  cache.set(key, b);
  return b;
}

/**
 * What a leftover is worth when it goes off, at `price` a pack (the item's own, or
 * what the packs bought cost): the freezer's part is used last and keeps, so it never is.
 */
function wasteOf(it: ComboItem, left: number, price: PackSize = it): number {
  let off = left - (it.frozen ?? 0);
  if (it.openedOnly && off > 1e-9) {
    const part = off % price.perPack;
    off = price.perPack - part < 1e-6 ? 0 : part;
  }
  return it.perishable && off > 1e-9 && price.perPack > 0 ? (off / price.perPack) * price.pence : 0;
}
const NOTHING = { pence: 0, waste: 0, buy: false };

/** What food that goes off before its use is worth, at the item's own pack price. */
const spoiled = (it: ComboItem, q: number) => (q > 1e-9 && it.perPack > 0 ? (q / it.perPack) * it.pence : 0);

/** About how many weeks a full search would look at. */
export function searchSize(p: ComboProblem): number {
  let size = 1;
  const sessions = [...new Set(p.places.map((x) => x.session))];
  for (const s of sessions) {
    const places = p.places.filter((x) => x.session === s);
    const n = Math.max(...places.map((x) => x.dishes.length));
    // Places that are alike need only one order of their dishes; places that differ need every order.
    const alike = places.every((x, k) => k === 0 || sameDishes(places[k - 1], x));
    let ways = 1;
    for (let k = 0; k < places.length; k++) ways = alike ? (ways * (n - k)) / (k + 1) : ways * (n - k);
    size *= Math.max(1, ways);
  }
  return size;
}

/**
 * Two places offer the same dishes, in the same order, each using the same food: then
 * swapping their dishes gives the same week. Places that feed different numbers differ.
 */
function sameDishes(a: { dishes: ComboDish[] }, b: { dishes: ComboDish[] }): boolean {
  return (
    a.dishes.length === b.dishes.length &&
    a.dishes.every((d, i) => {
      const e = b.dishes[i];
      return (
        d.key === e.key &&
        d.uses.length === e.uses.length &&
        d.uses.every((u, j) => u.item === e.uses[j].item && u.qty === e.uses[j].qty)
      );
    })
  );
}

const FULL_SEARCH = 400_000;

/**
 * The best weeks by score, and the cheapest (packs plus waste), each list best first.
 * A week has at most one dish to explore, and never all its dishes (from three up)
 * from one cuisine or one main meat, unless nothing else fits; past that, the spread
 * is the menu's, a cost in points for each repeat. (Holding a four-dish week to two
 * of a meat cost far more: shared packs of chicken are what make a cheap week.) Every week is
 * searched when there are few enough; otherwise it starts from `start` (an index into
 * each place's dishes, or -1) and swaps one dish at a time while that helps.
 */
export function searchWeeks(
  p: ComboProblem,
  opts: { start?: number[]; keep?: number } = {},
): { best: ComboChoice[]; cheapest: ComboChoice[] } {
  const most = Math.max(2, p.places.length - 1);
  const found = search(p, most, opts.start, opts.keep ?? 6);
  return found.best.length ? found : search(p, Infinity, opts.start, opts.keep ?? 6);
}

function search(
  p: ComboProblem,
  most: number,
  start: number[] | undefined,
  keep: number,
): { best: ComboChoice[]; cheapest: ComboChoice[] } {
  const n = p.places.length;
  const best: ComboChoice[] = [];
  const cheapest: ComboChoice[] = [];
  const seen = new Set<string>();
  if (!n || p.places.some((x) => !x.dishes.length)) return { best, cheapest };
  const basket = new Basket(p);
  const picks = new Array<number>(n).fill(-1);
  const used = new Set<string>();
  const free = (d: ComboDish) => !used.has(d.key) && basket.fits(d, most);

  const consider = () => {
    const score = basket.score();
    const cost = basket.pence + basket.waste;
    const better = best.length < keep || score > best[best.length - 1].score + 1e-9;
    const cheaper = cheapest.length < keep || cost < costOf(cheapest[cheapest.length - 1]) - 1e-9;
    if (!better && !cheaper) return;
    const sig = picks.join(",");
    if (seen.has(sig)) return;
    seen.add(sig);
    const c: ComboChoice = { picks: [...picks], score, pence: basket.pence, waste: basket.waste, items: basket.items };
    if (better) insert(best, c, keep, (a, b) => b.score - a.score);
    if (cheaper) insert(cheapest, c, keep, (a, b) => costOf(a) - costOf(b));
  };

  if (searchSize(p) <= FULL_SEARCH) {
    // Every week. Within a session, alike places take their dishes in list order, so no
    // week is counted twice; places that feed different numbers try every order.
    const order = p.places.map((x) => new Map(x.dishes.map((d, i) => [d.key, i])));
    const alike = p.places.map(
      (x, k) => k > 0 && p.places[k - 1].session === x.session && sameDishes(p.places[k - 1], x),
    );
    const walk = (k: number) => {
      if (k === n) return consider();
      const place = p.places[k];
      const before = alike[k] ? p.places[k - 1].dishes[picks[k - 1]] : null;
      const from = before ? (order[k].get(before.key) ?? -1) + 1 : 0;
      for (let d = from; d < place.dishes.length; d++) {
        const dish = place.dishes[d];
        if (!free(dish)) continue;
        used.add(dish.key);
        basket.add(dish);
        picks[k] = d;
        walk(k + 1);
        basket.remove(dish);
        used.delete(dish.key);
      }
      picks[k] = -1;
    };
    walk(0);
    return { best, cheapest };
  }

  // Too many to try: start from the given week and swap one dish at a time while it helps.
  for (let k = 0; k < n; k++) {
    const place = p.places[k];
    let d = start?.[k] ?? -1;
    if (d < 0 || !free(place.dishes[d])) d = place.dishes.findIndex(free);
    if (d < 0) return { best, cheapest };
    used.add(place.dishes[d].key);
    basket.add(place.dishes[d]);
    picks[k] = d;
  }
  consider();
  for (let round = 0; round < 60; round++) {
    let gain = 1e-9;
    let move: [number, number] | null = null;
    const now = basket.score();
    for (let k = 0; k < n; k++) {
      const place = p.places[k];
      const current = place.dishes[picks[k]];
      const was = picks[k];
      basket.remove(current);
      used.delete(current.key);
      for (let d = 0; d < place.dishes.length; d++) {
        const dish = place.dishes[d];
        if (d === was || !free(dish)) continue;
        basket.add(dish);
        picks[k] = d;
        consider();
        const g = basket.score() - now;
        if (g > gain) {
          gain = g;
          move = [k, d];
        }
        basket.remove(dish);
      }
      picks[k] = was;
      basket.add(current);
      used.add(current.key);
    }
    if (!move) break;
    const [k, d] = move;
    const place = p.places[k];
    basket.remove(place.dishes[picks[k]]);
    used.delete(place.dishes[picks[k]].key);
    basket.add(place.dishes[d]);
    used.add(place.dishes[d].key);
    picks[k] = d;
  }
  return { best, cheapest };
}

const costOf = (c: ComboCost) => c.pence + c.waste;

function insert<T>(list: T[], x: T, keep: number, cmp: (a: T, b: T) => number) {
  let i = list.length;
  while (i > 0 && cmp(x, list[i - 1]) < 0) i--;
  list.splice(i, 0, x);
  if (list.length > keep) list.pop();
}

// ------------------------------------------------------------------ the week

/** What the planner needs from the kitchen to cost a week. */
export type Kitchen = {
  stock: StockRow[];
  products: Product[];
  /** Cooked portions already in the fridge or freezer that the week can use: its cooks make fewer for them. */
  batches: StockBatch[];
  kcal: number;
  routine: Routine;
  rules: FoodRules;
  /**
   * A batch week's one delivery day, when known. Fresh food used later than it keeps
   * from then is frozen on arrival for that use when it freezes, and otherwise goes off
   * before it: that use is costed as waste (#319).
   */
  delivery?: string | null;
};

/** A cook session to fill, and how many mains it makes. */
export type ComboSession = { date: string; start: number; minutes?: number | null; dishes: number };

/** A week's cost the way the shopping list will see it. */
export type WeekCost = {
  /** Packs to buy after what's in the kitchen, in pence. */
  pence: number;
  /** The part of that for cupboard staples, which last for weeks. */
  cupboard: number;
  /** Fresh food left over that goes off, in pence. */
  waste: number;
  /** Lines on the list (or lists). */
  items: number;
  /** Shops with something to buy. */
  trips: number;
  /** The week's planned kcal, for the price per 1,000 kcal. */
  kcal: number;
};

const LONG_LIFE_DAYS = 14;

/**
 * Fresh food that a batch week's delivery can't keep for a late use: a shop freezes
 * fridge food that freezes on arrival for it (`buildList`), so only the rest goes off.
 */
const goesOffFirst = (ing: Ingredient) =>
  !ing.staple && ing.keeps !== undefined && !(ing.storage === "fridge" && ing.freezes);

/**
 * What one portion costs at a size (`scale` against the recipe as written): each
 * ingredient's share of its pack, at your product's price or a typical one. Shares,
 * not whole packs, so it compares recipes; the week's list is what you pay.
 */
export function portionCost(r: Recipe, products: Product[], scale = 1): number {
  let pence = 0;
  for (const l of linesFor(r, 1, scale)) {
    const item = INGREDIENTS.get(l.item);
    if (!item) continue;
    const size = packOptions(item, products)[0];
    pence += (l.qty / size.perPack) * size.pence;
  }
  return Math.round(pence);
}

/** Points a pound is worth: about a star's worth for every £2. */
const PER_POUND = 1;
/** Asked for a cheaper week, money counts six times as much. */
const PER_POUND_CHEAPER = 6;
const PER_ITEM = 0.15;
/** Whole packs: a dish grows by at most this much to finish one. */
export const ROUND_MAX = 1.15;

/**
 * The kitchen as a week starting on `start` can use it: food already past its date
 * counts as neither in stock nor waste. Food that goes off during the week is the
 * list's to judge, use by use (`fromKitchen`).
 */
function goodFrom(k: Kitchen, start: string): Kitchen {
  return { ...k, stock: goodStock(k.stock, start) };
}

function comboItem(key: string, k: Kitchen): ComboItem | null {
  const ing = INGREDIENTS.get(key);
  if (!ing) return null;
  const options = packOptions(ing, k.products);
  const row = k.stock.find((s) => s.item === key);
  return {
    key,
    perPack: options[0].perPack,
    pence: options[0].pence,
    ...(options.length > 1 && !ing.staple
      ? {
          sizes: options.map((o) => ({ perPack: o.perPack, pence: o.pence })),
          ...(ing.freezes ? { freezes: true } : {}),
          ...(opensShort(ing) ? { oneSize: true } : {}),
        }
      : {}),
    have: ing.staple ? 0 : Math.max(0, row?.qty ?? 0),
    ...(ing.staple ? { staple: row?.status === "have" ? ("in" as const) : ("out" as const) } : {}),
    // Fresh food goes off wherever it is kept (bread in the bread bin too), and food
    // that keeps less long once opened goes off once a pack is open.
    perishable: !ing.staple && ((ing.keeps ?? Infinity) < LONG_LIFE_DAYS || opensShort(ing)),
    ...(opensShort(ing) && (ing.keeps ?? Infinity) >= LONG_LIFE_DAYS ? { openedOnly: true } : {}),
    frozen: packsOf(row)
      .filter((p) => isFrozen(key, p))
      .reduce((t, p) => t + p.qty, 0),
  };
}

/**
 * The cost of a week as planned: sized and placed as the planner will, then shopped
 * for as the list will (one shop, or a fresh week's shops). Waste is fresh food left
 * at the end, bought or already in, that goes off.
 */
export function weekCost(plan: WeekPlan, kitchen: Kitchen): WeekCost {
  const k = goodFrom(kitchen, plan.start);
  const sized: WeekPlan = { ...plan, cooks: sizeCooks(plan, k.routine, k.kcal, k.batches) };
  const placed = assign(sized, k.routine, k.batches, k.kcal);
  return costOfPlaced(sized, placed, k);
}

function costOfPlaced(plan: WeekPlan, placed: Placement[], k: Kitchen): WeekCost {
  // Meals before the plan was made are history: nothing is bought for them.
  const from = plan.createdOn;
  const needs = weekNeeds(plan, placed, from ? { from } : {});
  const lists =
    plan.mode === "fresh" && plan.trips?.length
      ? splitTrips(needs, plan.trips, k.stock, k.products).trips.map((t) =>
          buildList(
            t.needs,
            k.stock.filter((x) => INGREDIENTS.get(x.item)?.staple),
            k.products,
            k.rules,
            t.date,
          ),
        )
      : [buildList(needs, k.stock, k.products, k.rules, k.delivery ?? null)];
  const delivery = plan.mode === "fresh" ? null : (k.delivery ?? null);
  // What the list's packs hold and cost, item by item: waste is priced at what was paid.
  const bought = new Map<string, PackSize>();
  // The size bought of food whose opened rest goes off (the list buys it in one size).
  const sizeOf = new Map<string, PackSize>();
  let pence = 0;
  let cupboard = 0;
  let items = 0;
  let trips = 0;
  for (const lines of lists) {
    const buying = lines.filter((l) => l.packs > 0);
    if (buying.length) trips++;
    items += buying.length;
    for (const l of buying) {
      pence += l.pence;
      if (l.item.staple) cupboard += l.pence;
      if (l.item.staple) continue;
      const was = bought.get(l.item.key) ?? { perPack: 0, pence: 0 };
      bought.set(l.item.key, { perPack: was.perPack + boughtQty(l), pence: was.pence + l.pence });
      const main = l.buys[0];
      if (main)
        sizeOf.set(l.item.key, {
          perPack: packInItemUnit(l.item, main.packQty, main.packUnit),
          pence: main.pence / main.packs,
        });
    }
  }
  const need = new Map(needs.map((n) => [n.item, n.qty]));
  let waste = 0;
  for (const key of new Set([...need.keys(), ...k.stock.filter((x) => x.qty > 0).map((x) => x.item)])) {
    const it = comboItem(key, k);
    if (!it?.perishable) continue;
    const ing = INGREDIENTS.get(key)!;
    const n = needs.find((x) => x.item === key);
    if (n && delivery && goesOffFirst(ing)) {
      // Used past its life from the delivery, and it can't be frozen: it goes off first.
      const late = fromKitchen(
        n,
        k.stock.find((x) => x.item === key),
      ).left.filter((u) => daysUntil(delivery, u.date) > (ing.keeps ?? Infinity));
      const b = bought.get(key);
      const price = b && b.perPack > 0 ? b : it;
      waste += (late.reduce((t, u) => t + u.qty, 0) / price.perPack) * price.pence;
    }
    if (n && opensShort(ing)) {
      // Use by use: an opened pack's rest that goes off before the next use, and what is open at the end.
      const left = fromKitchen(
        n,
        k.stock.find((x) => x.item === key),
      ).left;
      const size = sizeOf.get(key) ?? it;
      const o = openedPacks(ing, left, size.perPack);
      waste += ((o.wasted + o.rest) / size.perPack) * size.pence;
      continue;
    }
    const b = bought.get(key);
    waste += wasteOf(
      it,
      it.have + (b?.perPack ?? 0) - (need.get(key) ?? 0),
      b && !it.openedOnly ? b : (sizeOf.get(key) ?? it),
    );
  }
  let kcal = 0;
  for (const p of placed) {
    const r = p.recipe ? recipe(p.recipe) : undefined;
    if (r && !(from && p.date < from)) kcal += portionMacros(r).kcal * p.scale;
  }
  return { pence, cupboard, waste: Math.round(waste), items, trips, kcal: Math.round(kcal) };
}

export type ComboWeek = WeekCost & {
  /** The week's mains, in session order, with why each was picked. */
  cooks: Cook[];
  /** The week's other cooks (its breakfast batch), grown to finish a pack when they can. */
  rest?: Cook[];
};

const daysUntil = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const weekdayOf = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;

/**
 * The week's mains, chosen together. `week` is the rest of the week (its breakfast
 * batch, daily meals, weekend dinners and shops); `greedy` is the menu's own picks per
 * session, the start for weeks too big to search in full. A fresh week's sessions take
 * dishes that fit their time and keep in the fridge for the days they feed. With
 * `cheaper`, money counts for much more. Also returns the cheapest week found, when it
 * saves at least 50p on the chosen one.
 */
export function planCombo(input: {
  week: WeekPlan;
  sessions: ComboSession[];
  ranked: Ranked[];
  greedy: Recipe[][];
  kitchen: Kitchen;
  cheaper?: boolean;
}): { week: ComboWeek; cheaper: ComboWeek | null } | null {
  const { week, sessions, ranked } = input;
  const k = goodFrom(input.kitchen, week.start);
  const fresh = week.mode === "fresh";
  // The last session also feeds next week's first meals, before next week's first cook.
  const until = lastFeedsUntil(week.start, week.mode, k.routine);

  // The dishes each session may take, and how it scores them.
  const allowed = sessions.map((s, i) => {
    if (!fresh) return ranked.map((r) => ({ r, score: r.score }));
    const covers = daysUntil(s.date, sessions[i + 1]?.date ?? until);
    const weeknight = weekdayOf(s.date) < 5;
    const inTime = ranked.filter((r) => !s.minutes || r.recipe.totalMin <= s.minutes);
    const safe = inTime.filter((r) => r.recipe.keeps.fridgeDays >= covers);
    // Nothing fits the time: the quickest few, rather than no cook at all.
    const pool = safe.length
      ? safe
      : inTime.length
        ? inTime
        : [...ranked].sort((a, b) => a.recipe.totalMin - b.recipe.totalMin).slice(0, 3);
    return pool.map((r) => ({ r, score: r.score - (weeknight ? r.recipe.activeMin / 20 : 0) }));
  });

  // Portions per place, from the menu's own week: they hardly depend on which dish it is.
  const mainsOf = (picks: Recipe[][]): Cook[] =>
    sessions.flatMap((s, i) =>
      (picks[i] ?? []).map((r) => ({
        id: `${s.date}-${r.key}`,
        recipe: r.key,
        date: s.date,
        start: s.start,
        portions: 0,
        scale: 1,
      })),
    );
  const withMains = (mains: Cook[]): WeekPlan => ({ ...week, cooks: [...mains, ...week.cooks] });
  const greedyPlan = withMains(mainsOf(input.greedy));
  const greedySized: WeekPlan = { ...greedyPlan, cooks: sizeCooks(greedyPlan, k.routine, k.kcal, k.batches) };
  const placed = assign(greedySized, k.routine, k.batches, k.kcal);
  const places: { session: number; portions: number; greedy?: string }[] = [];
  sessions.forEach((s, i) => {
    const sized = greedySized.cooks.filter((c) => c.date === s.date && c.start === s.start && isMain(c));
    for (let d = 0; d < s.dishes; d++)
      places.push({ session: i, portions: sized[d]?.portions ?? 2, greedy: input.greedy[i]?.[d]?.key });
  });
  if (!places.length) return null;

  // The rest of the week's food, and every ingredient a dish could use.
  const baseNeeds = weekNeeds({ ...greedySized, cooks: greedySized.cooks.filter((c) => !isMain(c)) }, placed);
  // In a fresh week, food that would not keep from the first shop to the day it is
  // used is bought on the shop before that day, so it counts once per shop.
  const tripDates = fresh ? (week.trips ?? []).map((t) => t.date).sort() : [];
  const shopOf = (key: string, date: string) => {
    if (!tripDates.length || daysUntil(tripDates[0], date) <= (INGREDIENTS.get(key)?.keeps ?? Infinity)) return 0;
    return tripDates.reduce((at, d, i) => (d <= date ? i : at), 0);
  };
  // Food whose opened rest goes off and can't be frozen counts once for each stretch of
  // its opened life ("0" is the first shop's first stretch): a pack opened on Monday that
  // keeps 3 days does not serve Friday, which needs a pack of its own.
  const shopFor = (key: string, date: string) => {
    const shop = shopOf(key, date);
    const ing = INGREDIENTS.get(key);
    const stretch = ing && opensShort(ing) ? Math.floor(daysUntil(week.start, date) / ((ing.opened ?? 0) + 1)) : 0;
    return stretch ? `${shop}:${stretch}` : `${shop}`;
  };
  const index = new Map<string, number>();
  const items: ComboItem[] = [];
  const indexOf = (key: string, shop: string) => {
    let i = index.get(`${key}#${shop}`);
    if (i === undefined) {
      const it = comboItem(key, k);
      if (!it) return -1;
      i = items.length;
      // What the kitchen has is used first, so it counts against the first shop.
      items.push(shop !== "0" ? { ...it, have: 0 } : it);
      index.set(`${key}#${shop}`, i);
    }
    return i;
  };
  // In a batch week, a use past its life from the delivery of food that can't be frozen
  // for it goes off first: its quantity also counts on a spoiled entry of its own.
  const delivery = fresh ? null : (k.delivery ?? null);
  const spoiledAt = (key: string, date: string) => {
    const ing = INGREDIENTS.get(key);
    if (!delivery || !ing || !goesOffFirst(ing) || daysUntil(delivery, date) <= (ing.keeps ?? Infinity)) return -1;
    let i = index.get(`${key}#spoils`);
    if (i === undefined) {
      const it = comboItem(key, k);
      if (!it) return -1;
      i = items.length;
      items.push({ ...it, have: 0, frozen: 0, spoils: true });
      index.set(`${key}#spoils`, i);
    }
    return i;
  };
  const base: number[] = [];
  for (const n of baseNeeds)
    for (const u of n.at ?? [{ date: n.firstUse, qty: n.qty, use: "" }]) {
      const i = indexOf(n.item, shopFor(n.item, u.date));
      if (i >= 0) base[i] = (base[i] ?? 0) + u.qty;
      const j = spoiledAt(n.item, u.date);
      if (j >= 0) base[j] = (base[j] ?? 0) + u.qty;
    }
  const problem: ComboProblem = {
    items,
    base,
    places: places.map((pl) => ({
      session: pl.session,
      dishes: allowed[pl.session].map(({ r, score }) => {
        const uses = new Map<number, number>();
        for (const l of linesFor(r.recipe, pl.portions, cookScale(r.recipe, k.kcal))) {
          const i = indexOf(l.item, shopFor(l.item, sessions[pl.session].date));
          if (i >= 0) uses.set(i, (uses.get(i) ?? 0) + l.qty);
          const j = spoiledAt(l.item, sessions[pl.session].date);
          if (j >= 0) uses.set(j, (uses.get(j) ?? 0) + l.qty);
        }
        return {
          key: r.recipe.key,
          score,
          cuisine: r.recipe.cuisine,
          protein: mainProtein(r.recipe),
          explore: r.recipe.tags.includes("explore"),
          uses: [...uses].map(([item, qty]) => ({ item, qty })),
        };
      }),
    })),
    perPound: input.cheaper ? PER_POUND_CHEAPER : PER_POUND,
    perItem: PER_ITEM,
  };
  for (let i = 0; i < items.length; i++) base[i] = base[i] ?? 0;

  const found = searchWeeks(problem, {
    start: problem.places.map((pl, i) => pl.dishes.findIndex((d) => d.key === places[i].greedy)),
  });
  if (!found.best.length) return null;

  // The best few, costed exactly: sized, placed and shopped for as the week will be.
  const liked = (picks: number[]) => {
    let s = 0;
    const chosen = picks.map((d, i) => problem.places[i].dishes[d]);
    chosen.forEach((d, i) => {
      s += d.score;
      for (const e of chosen.slice(0, i)) s -= (e.cuisine === d.cuisine ? 2 : 0) + (e.protein === d.protein ? 1.5 : 0);
    });
    return s;
  };
  const toPicks = (c: ComboChoice): Recipe[][] =>
    sessions.map((_, i) =>
      c.picks
        .map((d, at) => ({ at, d }))
        .filter(({ at }) => problem.places[at].session === i)
        .map(({ at, d }) => recipe(problem.places[at].dishes[d].key)!),
    );
  const candidates = new Map<string, { picks: Recipe[][]; cost: WeekCost; score: number }>();
  for (const c of [...found.best, ...found.cheapest]) {
    const sig = c.picks.join(",");
    if (candidates.has(sig)) continue;
    const picks = toPicks(c);
    const cost = weekCost(withMains(mainsOf(picks)), k);
    const later = fresh ? Math.max(0, cost.trips - 1) : 0;
    const score =
      liked(c.picks) - (problem.perPound * (cost.pence + cost.waste)) / 100 - PER_ITEM * cost.items - 0.5 * later;
    candidates.set(sig, { picks, cost, score });
  }
  const all = [...candidates.values()];
  const byCost = [...all].sort((a, b) => costOf(a.cost) - costOf(b.cost) || b.score - a.score);
  const chosen = input.cheaper ? byCost[0] : [...all].sort((a, b) => b.score - a.score)[0];

  const rounded = roundToPacks(withMains(mainsOf(chosen.picks)), k, chosen.cost);
  const cheapest = byCost[0];
  const offer =
    !input.cheaper && cheapest !== chosen && costOf(rounded.cost) - costOf(cheapest.cost) >= 50 ? cheapest : null;
  return {
    week: {
      ...rounded.cost,
      cooks: explain(rounded.cooks.filter(isMain), ranked, k),
      rest: rounded.cooks.filter((c) => !isMain(c)).map((c) => withBiggerWhy(c, k)),
    },
    cheaper: offer ? { ...offer.cost, cooks: mainsOf(offer.picks) } : null,
  };
}

const isMain = (c: Cook) => recipe(c.recipe)?.meal === "main";

/**
 * Whole packs: when a fresh pack has some left, the dishes that use it (mains and the
 * breakfast batch alike) each grow by the same share, up to 15%, to finish it
 * (`Cook.round`), when the rest of what they need more of is left over too. Shakes,
 * meals made fresh and the cooks in `fixed` (cooked already) stay as they are but
 * still count as uses. A dish grows at most once. A bigger portion suits a bulk; it is
 * kept only when the week then costs no more and wastes less. Returns the week's
 * cooks, in the plan's order, and what the week costs.
 */
export function roundToPacks(
  plan: WeekPlan,
  k: Kitchen,
  cost: WeekCost = weekCost(plan, k),
  fixed: ReadonlySet<string> = new Set(),
): { cooks: Cook[]; cost: WeekCost } {
  const sized: WeekPlan = { ...plan, cooks: sizeCooks(plan, k.routine, k.kcal, k.batches) };
  const placed = assign(sized, k.routine, k.batches, k.kcal);
  const needs = weekNeeds(sized, placed);
  // Left over at the end of the week, by ingredient, as the list buys it.
  const left = new Map<string, number>();
  const list = buildList(needs, k.stock, k.products, k.rules, null);
  for (const l of list) if (!l.item.staple) left.set(l.item.key, l.spare);
  const usesOf = (c: Cook) => {
    const m = new Map<string, number>();
    for (const l of linesFor(recipe(c.recipe)!, c.portions, c.scale, c.meat))
      m.set(l.item, (m.get(l.item) ?? 0) + l.qty);
    return m;
  };
  const growable = sized.cooks
    .filter((c) => !fixed.has(c.id) && recipe(c.recipe) && c.portions > 0)
    .map((c) => ({ id: c.id, uses: usesOf(c) }));
  const round = new Map<string, number>();
  const options = [...left]
    .map(([item, spare]) => ({ item, spare, it: comboItem(item, k) }))
    .filter((o) => o.it?.perishable && o.spare > 1e-6)
    .sort((a, b) => (b.spare / b.it!.perPack) * b.it!.pence - (a.spare / a.it!.perPack) * a.it!.pence);
  for (const o of options) {
    const spare = left.get(o.item)!;
    if (spare <= 1e-6) continue;
    const group = growable.filter((c) => !round.has(c.id) && (c.uses.get(o.item) ?? 0) > 0);
    const used = group.reduce((t, c) => t + c.uses.get(o.item)!, 0);
    if (!group.length || used <= 0) continue;
    const f = 1 + spare / used;
    if (f > ROUND_MAX) continue;
    // What the group needs more of, item by item, must be left over too.
    const more = new Map<string, number>();
    for (const c of group)
      for (const [item, qty] of c.uses)
        if (!INGREDIENTS.get(item)?.staple) more.set(item, (more.get(item) ?? 0) + (f - 1) * qty);
    const fits = [...more].every(([item, extra]) => item === o.item || (left.get(item) ?? 0) + 1e-6 >= extra);
    if (!fits) continue;
    for (const [item, extra] of more) if (left.has(item)) left.set(item, left.get(item)! - extra);
    for (const c of group) round.set(c.id, Math.round(f * 1000) / 1000);
  }
  if (!round.size) return { cooks: plan.cooks, cost };
  const rounded: WeekPlan = {
    ...plan,
    cooks: plan.cooks.map((c) => (round.has(c.id) ? { ...c, round: round.get(c.id) } : c)),
  };
  const after = weekCost(rounded, k);
  return after.pence <= cost.pence && after.waste < cost.waste
    ? { cooks: rounded.cooks, cost: after }
    : { cooks: plan.cooks, cost };
}

const BIGGER = "Portions ";
const isBiggerWhy = (w: string) => w.startsWith(BIGGER) && w.includes("% bigger to finish the ");

/** "Portions 8% bigger to finish the spinach", for a cook grown to finish a pack. */
function biggerWhy(c: Cook, k: Kitchen): string | null {
  if (!c.round || c.round <= 1) return null;
  const r = recipe(c.recipe)!;
  const main = r.lines.find((l) => comboItem(l.item, k)?.perishable);
  const key = main?.item ?? r.lines[0].item;
  return `${BIGGER}${Math.round((c.round - 1) * 100)}% bigger to finish the ${(INGREDIENTS.get(key)?.name ?? key).toLowerCase()}`;
}

/** A cook's reasons with the whole-pack one put right for its round now. */
function withBiggerWhy(c: Cook, k: Kitchen): Cook {
  const kept = (c.why ?? []).filter((w) => !isBiggerWhy(w));
  const why = [biggerWhy(c, k), ...kept].filter((w): w is string => Boolean(w)).slice(0, 2);
  const out = { ...c };
  if (why.length) out.why = why;
  else delete out.why;
  return out;
}

/** A cook without its whole-pack round, or the reason that went with it. */
export function withoutRound(c: Cook): Cook {
  const { round: _old, ...rest } = c;
  const why = (rest.why ?? []).filter((w) => !isBiggerWhy(w));
  if (why.length) rest.why = why;
  else delete rest.why;
  return rest;
}

/**
 * Whole packs worked out again after an edit that sizes cooks afresh (a moved
 * session): the old rounds were for other portions, so they go from every cook not
 * in `cooked`, with their "bigger" reasons, and `roundToPacks` rounds the week again.
 * Returns the plan with its cooks put right.
 */
export function roundAgain(plan: WeekPlan, k: Kitchen, cooked: ReadonlySet<string> = new Set()): WeekPlan {
  const cleared: WeekPlan = {
    ...plan,
    cooks: plan.cooks.map((c) => {
      if (cooked.has(c.id)) return c;
      // Extra meat was for the old portions too: `finishMeat` works it out after this.
      const { meat: _old, ...rest } = c;
      return rest.round === undefined ? rest : withoutRound(rest);
    }),
  };
  const { cooks } = roundToPacks(cleared, goodFrom(k, plan.start), undefined, cooked);
  return { ...cleared, cooks: cooks.map((c) => (cooked.has(c.id) ? c : withBiggerWhy(c, k))) };
}

/** Why each main is in the week: a bigger portion to finish a pack, food shared, food used up, or the menu's reason. */
function explain(mains: Cook[], ranked: Ranked[], k: Kitchen): Cook[] {
  const name = (key: string) => (INGREDIENTS.get(key)?.name ?? key).toLowerCase();
  const fresh = (c: Cook) =>
    new Set(
      recipe(c.recipe)!
        .lines.map((l) => l.item)
        .filter((item) => comboItem(item, k)?.perishable),
    );
  return mains.map((c) => {
    const why: string[] = [];
    const r = recipe(c.recipe)!;
    const bigger = biggerWhy(c, k);
    if (bigger) why.push(bigger);
    const mine = fresh(c);
    let partner: { cook: Cook; shared: string[] } | null = null;
    for (const o of mains) {
      if (o === c || o.recipe === c.recipe) continue;
      const shared = [...fresh(o)].filter((x) => mine.has(x));
      if (shared.length > (partner?.shared.length ?? 0)) partner = { cook: o, shared };
    }
    if (partner)
      why.push(
        `Shares the ${partner.shared.slice(0, 2).map(name).join(" and ")} with ${recipe(partner.cook.recipe)!.name}`,
      );
    const have = r.lines.find((l) => {
      const ing = INGREDIENTS.get(l.item);
      return ing && !ing.staple && (k.stock.find((s) => s.item === l.item)?.qty ?? 0) > 0;
    });
    if (have) why.push(`Uses the ${name(have.item)} you have`);
    const reason = ranked.find((x) => x.recipe.key === c.recipe)?.reasons[0];
    if (reason) why.push(reason);
    // Nothing shared or used up: what a portion costs is why it is good value.
    if (!why.length)
      why.push(`About ${money(portionCost(r, k.products, cookScale(r, k.kcal) * (c.round ?? 1)))} a portion`);
    return { ...c, why: [...new Set(why)].slice(0, 2) };
  });
}
