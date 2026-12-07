// Which packs to buy when Sainsbury's sells an ingredient in more than one size.
//
// The week is short of some amount; each size has its pack and price. Every mix of
// whole packs that covers the shortfall is costed as what it costs plus what it
// leaves that goes off, and the cheapest wins. 800 g from packs of 600 g and 900 g:
// one 900 g pack rather than two 600 g ones when that costs less, waste included.
// The caller says what a leftover is worth (food that freezes keeps, so it is
// worth nothing lost). One size alone buys exactly as the list always has: a pack
// that falls 2% short still does. The same mix, the same week. Pure, so it is tested.

/** One size: a pack, in the unit dishes count in, and its price in pence. */
export type PackSize = { perPack: number; pence: number };

/** A mix of sizes: how many packs of each (by index), what they hold and cost, and the waste. */
export type PackMix = { counts: number[]; packs: number; qty: number; pence: number; waste: number };

/** Sizes tried together at most: more than this and only the cheapest by the gram are. */
const MOST_SIZES = 4;

/**
 * The mix of whole packs that covers `short` for least cost plus waste. `waste` says
 * what a leftover (`left`, in the item's unit) of a mix is worth when it goes off.
 * With `single`, the packs are all of one size (food whose opened rest goes off,
 * where a second size would be a second open pack). Ties go to the mix that leaves
 * less, then to fewer packs, then to the earlier size.
 */
export function cheapestMix(
  sizes: PackSize[],
  short: number,
  waste: (left: number, mix: { qty: number; pence: number }) => number,
  single = false,
): PackMix {
  const n = sizes.length;
  const none: PackMix = { counts: new Array<number>(n).fill(0), packs: 0, qty: 0, pence: 0, waste: 0 };
  if (!(short > 1e-9) || !n) return none;
  const tried = triedSizes(sizes);
  let best: PackMix | null = null;
  const counts = new Array<number>(n).fill(0);
  const consider = () => {
    let qty = 0;
    let pence = 0;
    let packs = 0;
    counts.forEach((c, i) => {
      qty += c * sizes[i].perPack;
      pence += c * sizes[i].pence;
      packs += c;
    });
    const w = waste(Math.max(0, qty - short), { qty, pence });
    const mix: PackMix = { counts: [...counts], packs, qty, pence, waste: w };
    if (!best || better(mix, best)) best = mix;
  };
  const packsFor = (r: number, per: number) => Math.max(1, Math.ceil(r / per - 0.02));
  if (single || tried.length === 1) {
    for (const i of tried) {
      counts[i] = packsFor(short, sizes[i].perPack);
      consider();
      counts[i] = 0;
    }
    return best ?? none;
  }
  // Each size but the last takes 0 up to enough packs on its own; the last makes up the rest.
  const walk = (k: number, r: number) => {
    if (r <= 1e-9) return consider();
    const i = tried[k];
    const need = packsFor(r, sizes[i].perPack);
    if (k === tried.length - 1) {
      counts[i] = need;
      consider();
      counts[i] = 0;
      return;
    }
    for (let c = 0; c <= need; c++) {
      counts[i] = c;
      walk(k + 1, c === need ? 0 : r - c * sizes[i].perPack);
    }
    counts[i] = 0;
  };
  walk(0, short);
  return best ?? none;
}

/** The sizes to try, by index: all of them, or the cheapest by the gram when there are many. */
function triedSizes(sizes: PackSize[]): number[] {
  const all = sizes.map((_, i) => i).filter((i) => sizes[i].perPack > 0);
  if (all.length <= MOST_SIZES) return all;
  const perGram = (i: number) => sizes[i].pence / sizes[i].perPack;
  return [...all]
    .sort((a, b) => perGram(a) - perGram(b) || a - b)
    .slice(0, MOST_SIZES)
    .sort((a, b) => a - b);
}

function better(a: PackMix, b: PackMix): boolean {
  const ca = a.pence + a.waste;
  const cb = b.pence + b.waste;
  if (Math.abs(ca - cb) > 1e-6) return ca < cb;
  if (Math.abs(a.qty - b.qty) > 1e-6) return a.qty < b.qty;
  if (a.packs !== b.packs) return a.packs < b.packs;
  // The earlier size: the first count that differs is higher.
  for (let i = 0; i < a.counts.length; i++) if (a.counts[i] !== b.counts[i]) return a.counts[i] > b.counts[i];
  return false;
}
