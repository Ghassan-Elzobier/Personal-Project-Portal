"use client";

import Link from "next/link";
import { useCallback, useState, useTransition } from "react";
import { toast } from "@/components/toaster";
import type { Tag } from "@/lib/life/allergens";
import { aislesToVisit, basketProgress, pounds, toggle } from "@/lib/life/basket";
import { opensInStore, shopControls, shopPhase } from "@/lib/life/shop-phase";
import { FSA_ADVICE } from "@/lib/life/leftovers";
import type { Aisle, PackUnit, Unit } from "@/lib/life/ingredients";
import { parsePrice, smartList, toAdd } from "@/lib/life/order";
import { packFromLink } from "@/lib/life/pack";
import {
  confirmDelivery,
  confirmTrip,
  cookExtra,
  cookPlanned,
  freezePack,
  markOrdered,
  markStaple,
  moveCookSession,
  moveShop,
  removeProduct,
  saveProduct,
  setBatch,
  setBatchFineUntil,
  setStock,
  editStock,
  tickShop,
  uncook,
  undoDelivery,
  undoShopMove,
  undoTrip,
} from "../actions";
import { ActionButton, MoveWhen, Sheet, useAction } from "../kit";
import { Chip, ErrorNote, ToggleChip } from "@/components/ui";
import { useTicks, type Ticks } from "./use-ticks";

const NO_TICKS: Ticks = { ticked: [], missing: [] };

// ---------------------------------------------------------------------------
// Shop
// ---------------------------------------------------------------------------

/** A Sainsbury's product saved for an ingredient: one of the sizes it comes in. */
export type SavedProduct = {
  name: string;
  url: string;
  packQty: number;
  packUnit: PackUnit;
  /** Its pack for people: "900 g". */
  pack: string;
  pence: number | null;
  checked: Tag[];
};

export type ShopLine = {
  item: string;
  name: string;
  aisle: Aisle;
  need: string;
  have: string | null;
  /** Packs of the main size to buy, 0 when the kitchen has enough. */
  packs: number;
  pack: string;
  /** Other sizes it buys besides, when a mix costs least. */
  also: { name: string; packs: number; pack: string; link: string }[];
  /** Pence for every pack it buys. */
  pence: number;
  price: string;
  estimate: boolean;
  spare: string | null;
  link: string;
  /** The main size's product. */
  product: SavedProduct | null;
  /** Every product saved for it, biggest pack first. */
  saved: SavedProduct[];
  checks: { tag: Tag; label: string }[];
  allChecks: { tag: string; label: string }[];
  freeze: boolean;
  /** Part of it to freeze on arrival, for a use past its fridge life. */
  freezePart: { amount: string; for: string } | null;
  firstUse: string;
  uses: string[];
  staple: boolean;
  defaultPack: { qty: number; unit: PackUnit };
  /** The units a pack of it can be given in. */
  units: PackUnit[];
  /** The pack size its link gives, when the saved pack disagrees with it. */
  packCheck: string | null;
};

export function ShopView({
  start,
  lines,
  aisles,
  total,
  ordered,
  orderedTotal,
  delivered,
  deliveryDay,
  unchecked,
  trip,
  ticks,
  notFound,
  next,
  budgetPence,
  weekLeftPence,
}: {
  start: string;
  lines: ShopLine[];
  aisles: Aisle[];
  total: {
    price: string;
    food: string;
    cupboard: string | null;
    estimated: boolean;
    packs: number;
    budget: string | null;
    over: boolean;
    /** A fresh week's food so far and still to buy, against the budget. */
    week?: string;
  };
  ordered: string | null;
  /** The trolley total from Sainsbury's checkout, when you typed it. */
  orderedTotal?: string | null;
  delivered: string | null;
  deliveryDay: string;
  unchecked: { item: string; name: string }[];
  /**
   * One shop of a fresh week: Done shopping replaces the delivery buttons, and Move
   * takes it (and the cooks that need its food) to another day or time.
   */
  trip?: {
    id: string;
    title: string;
    when: string;
    early: string[];
    date: string;
    start: number;
    /** Its time has gone and it isn't done. */
    missed: boolean;
    /** The days it may move to: the rest of its meal week. */
    days: { date: string; label: string }[];
    /** Where Move starts for a missed shop: a time still to come. */
    offer?: { date: string; start: number };
  };
  /** What is in the basket or trolley, what the shop didn't have, and which way, as saved. */
  ticks?: Ticks;
  /** What this shop didn't have and the server has moved on (`to`: the shop it's on now). */
  notFound?: { line: ShopLine; to: string | null }[];
  /** The shop after this one, where anything not found goes. */
  next?: string | null;
  /** What this shop may spend: the week's budget less the other shops. */
  budgetPence?: number | null;
  /** What's left of this week's amount in Money, before this shop. */
  weekLeftPence?: number | null;
}) {
  const [pick, setPick] = useState<ShopLine | null>(null);
  const [arrive, setArrive] = useState(false);
  const [ordering, setOrdering] = useState(false);
  // Moving a fresh week's shop moves the week with it: the toast says what followed, and Undo puts it all back.
  const [moving, setMoving] = useState(false);
  const [movePending, startMove] = useTransition();
  const moveTo = (date: string, at: number) =>
    trip &&
    startMove(async () => {
      const r = await moveShop(start, trip.id, { date, at });
      if (r.error !== undefined) return void toast(r.error, { tone: "error" });
      setMoving(false);
      toast(r.said, {
        action: {
          label: "Undo",
          onClick: () =>
            startMove(async () => {
              const back = await undoShopMove(start);
              if (back.error) toast(back.error, { tone: "error" });
            }),
        },
      });
    });
  const saved = ticks ?? NO_TICKS;
  // The switch is the phone's own; once the shop is delivered the phase ignores it.
  const [inStore, setInStore] = useState(opensInStore(saved));
  const show = shopControls(shopPhase({ trip: !!trip, ordered: !!ordered, delivered: !!delivered, inStore }));
  const basketMode = show.basket;
  const tripId = trip?.id ?? null;
  const send = useCallback(
    async (value: Ticks) => {
      const r = await tickShop(start, tripId, value.ticked, value.missing, value.via);
      if (r && "error" in r && r.error) {
        toast(r.error, { tone: "error" });
        return "refused" as const;
      }
      return "sent" as const;
    },
    [start, tripId],
  );
  const { ticks: basket, set: setBasket, waiting } = useTicks(`portal.ticks.${start}.${tripId ?? "week"}`, saved, send);
  const missing = new Set(basket.missing);
  const onList = lines.filter((l) => l.packs > 0);
  // A line the server moved on comes back at once on "Found it", before the page catches up.
  const back = (notFound ?? []).filter((n) => !missing.has(n.line.item)).map((n) => n.line);
  const buying = [...onList.filter((l) => !missing.has(l.item)), ...back];
  const gone = [
    ...(notFound ?? []).filter((n) => missing.has(n.line.item)),
    ...onList.filter((l) => missing.has(l.item)).map((line) => ({ line, to: next ?? null })),
  ];
  const covered = lines.filter((l) => l.packs === 0);
  const byAisle = aisles
    .map((a) => ({ aisle: a, lines: buying.filter((l) => l.aisle === a) }))
    .filter((g) => g.lines.length);
  const progress = basketProgress(buying, basket.ticked, basket.missing, budgetPence ?? null);
  const visit = aislesToVisit(buying, aisles, basket.missing);
  const upNext = toAdd(buying, basket.ticked, basket.missing)[0] ?? null;
  const unpicked = buying.filter((l) => !l.product).length;
  const open = !ordered && !delivered;
  const { run } = useAction();
  // A tick, an untick or "not available", saved with the way it was made.
  const mark = (item: string, to: "got" | "missing" | "open") =>
    setBasket({ ...toggle(basket, item, to), via: basketMode ? "store" : "online" });

  const copy = async () => {
    const text = smartList(buying, basket.ticked, basket.missing);
    if (!text) {
      toast(`Everything on the list is in the ${basketMode ? "basket" : "trolley"} already.`);
      return;
    }
    const n = text.split("\n").length;
    try {
      await navigator.clipboard.writeText(text);
      toast(`Copied ${n} ${n === 1 ? "item" : "items"}. In the Sainsbury's app, open SmartLists and paste them.`);
    } catch {
      toast("Couldn't copy on this device.", { tone: "error" });
    }
  };

  return (
    <section className="space-y-4" aria-label={trip?.title}>
      <div className="space-y-3 card-life">
        {trip && (
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="text-lg font-semibold">{trip.title}</h2>
            <p className={`text-sm ${trip.missed ? "text-sand" : "text-muted"}`}>
              {trip.missed ? `Missed: ${trip.when}` : trip.when}
            </p>
          </div>
        )}
        {trip?.missed && (
          <p className="text-sm text-body">
            Its time has gone. Move it to when you&apos;ll shop: the cooks and meals that need its food move to after
            it.
          </p>
        )}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-2xl font-bold tabular-nums">
            {total.estimated ? "≈ " : ""}
            {total.price}
          </p>
          <p className="text-sm text-muted tabular-nums">
            {total.packs} packs · {buying.length} items
          </p>
        </div>
        <p className="text-sm text-body tabular-nums">
          {trip ? `Food this shop ${total.food}` : `Food this week ${total.food}`}
          {total.week && <span className="text-muted"> · the week {total.week}</span>}
          {total.budget && <span className={total.over ? "text-sand" : "text-muted"}> of your {total.budget}</span>}
          {total.cupboard && <span className="text-muted"> · cupboard stock-up {total.cupboard}, lasts weeks</span>}
        </p>
        <p className="text-sm text-body">
          {
            {
              "in-store": `Tick each item as it goes in the basket. Can't find one? Tap Not found and it ${next ? `moves to ${next}` : "waits for a top-up"}. Tap Done shopping when you're home.`,
              trip: `Everything the days until the next shop need. Tap Open next to add each item on Sainsbury's, or Shop in store to tick it off as you go. Tap Done shopping when you're home.`,
              delivered: `Delivered ${delivered}. It's all in the cupboard tab.`,
              ordered: `Ordered ${ordered}${orderedTotal ? `, ${orderedTotal} at checkout against an estimate of ${total.estimated ? "≈" : ""}${total.price}` : ""}. When it arrives, tap Delivery arrived and untick anything missing.`,
              links: `For delivery by ${deliveryDay}. Tap Open next to add each item on Sainsbury's, or copy the list into SmartLists in the Sainsbury's app. Then tap I've ordered it.`,
            }[show.line]
          }
        </p>
        <div className="flex flex-wrap gap-2">
          {show.doneShopping && (
            <button type="button" onClick={() => setArrive(true)} className="btn-life" disabled={!buying.length}>
              Done shopping
            </button>
          )}
          {show.shopInStore && (
            <button type="button" onClick={() => setInStore((v) => !v)} className="btn-soft" aria-pressed={basketMode}>
              {basketMode ? "Use the links" : "Shop in store"}
            </button>
          )}
          {show.move && trip && trip.days.length > 0 && (
            <button
              type="button"
              onClick={() => setMoving((m) => !m)}
              className={trip.missed && !moving ? "btn-life" : "btn-soft"}
              aria-expanded={moving}
            >
              {moving ? "Cancel" : "Move"}
            </button>
          )}
          {show.order && (
            <button type="button" onClick={() => setOrdering(true)} className="btn-life">
              I&apos;ve ordered it
            </button>
          )}
          {show.deliveryArrived && (
            <button type="button" onClick={() => setArrive(true)} className={ordered ? "btn-life" : "btn-soft"}>
              Delivery arrived
            </button>
          )}
          {show.notOrderedYet && (
            <ActionButton action={() => markOrdered(start, false)} className="btn-soft">
              Not ordered yet
            </ActionButton>
          )}
          {show.undoDelivery && (
            <ActionButton
              action={() => undoDelivery(start)}
              className="btn-soft"
              confirm="Take this delivery back out of stock?"
            >
              Undo delivery
            </ActionButton>
          )}
          <button type="button" onClick={copy} className="btn-soft">
            Copy for SmartLists
          </button>
        </div>
        {moving && trip && (
          <MoveWhen
            key={`${trip.id}:${trip.date}:${trip.start}`}
            days={trip.days}
            date={trip.offer?.date ?? trip.date}
            time={trip.offer?.start ?? trip.start}
            submit="Move shop"
            pending={movePending}
            onMove={moveTo}
          />
        )}
        {!basketMode && open && unpicked > 0 ? (
          <p className="text-xs text-faint">
            {unpicked === 1
              ? "1 item has no product yet, so its link opens a search."
              : `${unpicked} items have no product yet, so their links open a search.`}{" "}
            Pick a product once and the link goes straight to it every week.
          </p>
        ) : (
          total.estimated && (
            <p className="text-xs text-faint">
              Prices marked ≈ are typical ones until you pick the product and its price.
            </p>
          )
        )}
      </div>

      {unchecked.length > 0 && !delivered && <HaveThese items={unchecked} />}

      {(basketMode || (open && buying.length > 0)) && (
        <div
          className="sticky top-16 z-10 space-y-1 card-life py-3 shadow-lg"
          aria-live="polite"
          aria-label={basketMode ? "Basket" : "Trolley"}
        >
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-xl font-bold tabular-nums">
              {pounds(progress.pence)} in the {basketMode ? "basket" : "trolley"}
            </span>
            <span className="text-sm text-muted tabular-nums">
              {progress.got} of {progress.of}
            </span>
          </p>
          <p className="text-sm text-body tabular-nums">
            About {pounds(progress.left)} to go
            {progress.spare !== null && budgetPence != null && (
              <span className={progress.spare < 0 ? "text-sand" : "text-muted"}>
                {" "}
                ·{" "}
                {progress.spare < 0
                  ? `${pounds(-progress.spare)} over this shop's ${pounds(budgetPence)}`
                  : `${pounds(progress.spare)} left of this shop's ${pounds(budgetPence)}`}
              </span>
            )}
          </p>
          {weekLeftPence != null && (
            <p
              className={`text-xs tabular-nums ${weekLeftPence - progress.pence - progress.left < 0 ? "text-sand" : "text-muted"}`}
            >
              {weekLeftPence - progress.pence - progress.left < 0
                ? `${pounds(progress.pence + progress.left - weekLeftPence)} over this week's amount after this shop`
                : `${pounds(weekLeftPence - progress.pence - progress.left)} left this week after this shop`}
            </p>
          )}
          {basketMode && visit.length > 0 && (
            <p className="text-xs text-muted">
              {visit.length} {visit.length === 1 ? "aisle" : "aisles"}: {visit.join(" · ")}
            </p>
          )}
          {!basketMode &&
            (upNext ? (
              <div className="pt-2">
                <a
                  href={upNext.link}
                  target="_blank"
                  rel="noreferrer noopener"
                  onClick={() => mark(upNext.item, "got")}
                  className="btn-life w-full min-w-0"
                >
                  <span className="min-w-0 truncate">
                    Open next: {upNext.product?.name ?? upNext.name} × {upNext.packs}
                  </span>
                </a>
              </div>
            ) : (
              <p className="text-sm text-body">
                Everything is in the trolley. Check out on Sainsbury&apos;s, then tap{" "}
                {trip ? "Done shopping when it's home" : "I've ordered it"}.
              </p>
            ))}
          {waiting && <p className="text-xs text-faint">Saved on this phone. It sends when there&apos;s signal.</p>}
        </div>
      )}

      {basketMode &&
        byAisle.map((g) => (
          <section key={g.aisle} className="space-y-2" aria-label={g.aisle}>
            <h2 className="px-1 eyebrow">{g.aisle}</h2>
            <ul className="divide-y divide-white/5 card-life p-0">
              {g.lines.map((l) => {
                const got = basket.ticked.includes(l.item);
                return (
                  <li key={l.item} className="flex min-w-0 items-center gap-1 p-2">
                    <button
                      type="button"
                      aria-pressed={got}
                      onClick={() => mark(l.item, got ? "open" : "got")}
                      className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 text-left hover:bg-white/5"
                    >
                      <span
                        aria-hidden
                        className={`grid size-9 shrink-0 place-items-center rounded-full font-bold ring-1 ${got ? "bg-mint text-primary ring-mint" : "bg-white/5 text-transparent ring-white/20"}`}
                      >
                        ✓
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block font-medium wrap-break-word ${got ? "text-muted line-through" : ""}`}>
                          {l.product?.name ?? l.name} <span className="text-muted">× {l.packs}</span>
                          {l.also.map((a) => (
                            <span key={a.link} className="block text-sm">
                              and {a.name} <span className="text-muted">× {a.packs}</span>
                            </span>
                          ))}
                        </span>
                        <span className="block text-xs text-muted tabular-nums">
                          {l.estimate ? "≈" : ""}
                          {l.price}
                          {trip?.early.includes(l.item) ? ` · wanted ${l.firstUse}` : ""}
                        </span>
                      </span>
                    </button>
                    {!got && (
                      <button
                        type="button"
                        onClick={() => mark(l.item, "missing")}
                        className="min-h-11 shrink-0 px-2 text-xs text-muted hover:text-sand"
                        aria-label={`${l.product?.name ?? l.name} not found`}
                      >
                        Not found
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

      {!basketMode &&
        byAisle.map((g) => (
          <section key={g.aisle} className="space-y-2" aria-label={g.aisle}>
            <h2 className="px-1 eyebrow">{g.aisle}</h2>
            <ul className="divide-y divide-white/5 card-life p-0">
              {g.lines.map((l) => {
                // In the trolley: opened from the list, and saved, so it survives going to Sainsbury's and back.
                const got = basket.ticked.includes(l.item);
                const label = l.product?.name ?? l.name;
                return (
                  <li key={l.item} className="flex min-w-0 items-start gap-3 p-3">
                    <a
                      href={l.link}
                      target="_blank"
                      rel="noreferrer noopener"
                      onClick={() => {
                        if (open && !got) mark(l.item, "got");
                      }}
                      className={`tap size-11 shrink-0 rounded-full text-sm font-bold ring-1 ${got ? "bg-mint text-primary ring-mint" : "bg-white/5 text-mint ring-mint/30"}`}
                      aria-label={
                        got || !open
                          ? `Open ${label} on Sainsbury's`
                          : `Open ${label} on Sainsbury's and mark it in the trolley`
                      }
                    >
                      {got ? "✓" : `×${l.packs}`}
                    </a>
                    <div className="min-w-0 flex-1">
                      <p className={`font-medium wrap-break-word ${got && open ? "text-muted line-through" : ""}`}>
                        {label} <span className="text-muted">× {l.packs}</span>
                      </p>
                      {l.also.map((a) => (
                        <a
                          key={a.link}
                          href={a.link}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="block text-sm wrap-break-word text-mint underline"
                        >
                          and {a.name} × {a.packs}
                        </a>
                      ))}
                      <p className="text-xs text-muted tabular-nums">
                        {l.staple ? "Running low" : `${l.need} needed${l.have ? `, ${l.have} in` : ""}`} · {l.pack}{" "}
                        packs · {l.estimate ? "≈" : ""}
                        {l.price}
                        {l.spare ? ` · ${l.spare}` : ""}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {trip?.early.includes(l.item) && <Chip tone="sand">Wanted {l.firstUse}, before this shop</Chip>}
                        {l.freeze && <Chip tone="ice">Freeze on arrival · for {l.firstUse}</Chip>}
                        {l.freezePart && (
                          <Chip tone="ice">
                            Freeze {l.freezePart.amount} on arrival · for {l.freezePart.for}
                          </Chip>
                        )}
                        {l.packCheck && <Chip tone="sand">Check the pack size: its link says {l.packCheck}</Chip>}
                        {l.checks.map((c) => (
                          <Chip key={c.tag} tone="sand">
                            Check label: {c.label.split(" (")[0]}
                          </Chip>
                        ))}
                      </div>
                      {open &&
                        (got ? (
                          <button
                            type="button"
                            onClick={() => mark(l.item, "open")}
                            className="-mb-2 -ml-2 min-h-11 px-2 text-xs text-muted hover:text-white"
                            aria-label={`Undo ${label}`}
                          >
                            Undo
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => mark(l.item, "missing")}
                            className="-mb-2 -ml-2 min-h-11 px-2 text-xs text-muted hover:text-sand"
                            aria-label={`${label} not available`}
                          >
                            Not available
                          </button>
                        ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPick(l)}
                      className="min-h-11 shrink-0 px-2 text-xs text-mint hover:underline"
                    >
                      {l.product ? "Product" : "Pick"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

      {gone.length > 0 && (
        <section className="space-y-2" aria-label="Not found">
          <h2 className="px-1 eyebrow">Not found</h2>
          <ul className="divide-y divide-white/5 card-life p-0">
            {gone.map(({ line, to }) => (
              <li key={line.item} className="flex min-w-0 items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium wrap-break-word text-muted">
                    {line.product?.name ?? line.name} × {line.packs}
                  </p>
                  <p className="text-xs text-faint">
                    {to ? `Moved to ${to}` : "No shop after this one: buy it as a top-up"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => mark(line.item, "open")}
                  className="min-h-11 shrink-0 px-2 text-sm text-mint hover:underline"
                  aria-label={`Found ${line.product?.name ?? line.name} after all`}
                >
                  Found it
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {covered.length > 0 && (
        <details className="card-life text-sm">
          <summary className="cursor-pointer text-body">Already in the kitchen ({covered.length})</summary>
          <ul className="mt-2 space-y-1 text-muted">
            {covered.map((l) => (
              <li key={l.item}>
                {l.name}
                {l.have ? ` · ${l.have}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}

      <Sheet
        open={pick !== null}
        onClose={() => setPick(null)}
        title={pick ? `Sainsbury's product for ${pick.name.toLowerCase()}` : ""}
      >
        {pick && <ProductSheet line={pick} onDone={() => setPick(null)} />}
      </Sheet>

      <Sheet open={arrive} onClose={() => setArrive(false)} title={trip ? "What did you get?" : "What arrived?"}>
        {arrive && (
          <Arrived
            lines={buying}
            initial={basketMode && basket.ticked.length ? basket.ticked : undefined}
            note={
              basketMode && basket.ticked.length
                ? "What you ticked in the shop is ticked here. Tick anything you picked up without ticking."
                : trip
                  ? "Everything is ticked. Untick what you couldn't get, and it moves to the next shop."
                  : undefined
            }
            onConfirm={async (got) => {
              const ok = trip
                ? await run(() => confirmTrip(start, trip.id, got), "Your shopping is in the kitchen.")
                : await run(() => confirmDelivery(start, got), "Delivery is in the kitchen.");
              if (ok) setArrive(false);
            }}
          />
        )}
      </Sheet>

      <Sheet open={ordering} onClose={() => setOrdering(false)} title="Your order">
        <OrderForm
          start={start}
          estimate={`${total.estimated ? "≈" : ""}${total.price}`}
          onDone={() => setOrdering(false)}
        />
      </Sheet>
    </section>
  );
}

/** Ordered on Sainsbury's: the trolley total from the checkout, if you have it, so the week shows what it really cost. */
function OrderForm({ start, estimate, onDone }: { start: string; estimate: string; onDone: () => void }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const { pending, run } = useAction();
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const pence = parsePrice(text);
        if (pence === undefined) {
          setProblem("Type the total as it shows at the checkout, like 71.40, or leave it empty.");
          return;
        }
        if (await run(() => markOrdered(start, true, pence), "Marked as ordered.")) onDone();
      }}
    >
      <p className="text-sm text-body">
        Add the trolley total from Sainsbury&apos;s checkout if you have it. The list&apos;s estimate is {estimate}.
      </p>
      <label className="block">
        <span className="field-label">Trolley total £</span>
        <input
          className="field-input"
          inputMode="decimal"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(null);
          }}
          placeholder="optional"
        />
      </label>
      {problem && <ErrorNote message={problem} />}
      <button type="submit" className="btn-life w-full" disabled={pending} aria-busy={pending}>
        Save order
      </button>
    </form>
  );
}

/** A fresh week's shops already done, each with Undo in case it was tapped too soon. */
export function DoneTrips({
  start,
  trips,
}: {
  start: string;
  trips: { id: string; title: string; when: string; price: string | null }[];
}) {
  return (
    <section className="space-y-2" aria-label="Shops done">
      <h2 className="px-1 eyebrow">Done</h2>
      <ul className="divide-y divide-white/5 card-life p-0">
        {trips.map((t) => (
          <li key={t.id} className="flex min-w-0 items-center gap-3 p-3">
            <Chip tone="mint">✓</Chip>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{t.title}</p>
              <p className="text-xs text-muted tabular-nums">
                {t.when}
                {t.price ? ` · ${t.price}` : ""}
              </p>
            </div>
            <ActionButton
              action={() => undoTrip(start, t.id)}
              className="card-action shrink-0"
              confirm={`Take ${t.title} back out of the kitchen?`}
              done="Undone."
            >
              Undo
            </ActionButton>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Staples nobody has said anything about yet: one tap each says you have it, so it isn't bought. */
function HaveThese({ items }: { items: { item: string; name: string }[] }) {
  const [have, setHave] = useState<Set<string>>(new Set());
  const { pending, run } = useAction();
  return (
    <section className="space-y-3 card-life" aria-labelledby="have-title">
      <div>
        <h2 id="have-title" className="font-semibold">
          Already have any of these?
        </h2>
        <p className="text-sm text-muted">
          Cupboard staples are tracked as have, low or out, not weighed. Tick what you have and it comes off the list.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {items.map((i) => (
          <button
            key={i.item}
            type="button"
            aria-pressed={have.has(i.item)}
            onClick={() =>
              setHave((s) => {
                const n = new Set(s);
                if (n.has(i.item)) n.delete(i.item);
                else n.add(i.item);
                return n;
              })
            }
            className={`min-h-10 rounded-full px-3.5 text-sm ring-1 ${have.has(i.item) ? "bg-mint/15 text-mint ring-mint/40" : "bg-white/5 text-body ring-white/10"}`}
          >
            {i.name}
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={pending || have.size === 0}
        aria-busy={pending}
        onClick={() =>
          void run(
            () =>
              setStock(
                [...have].map((item) => ({ item, status: "have" as const })),
                "set",
              ),
            "Taken off the list.",
          )
        }
        className="btn-life"
      >
        I have {have.size || "these"}
      </button>
    </section>
  );
}

function Arrived({
  lines,
  onConfirm,
  note,
  initial,
}: {
  lines: ShopLine[];
  onConfirm: (got: string[]) => Promise<void>;
  note?: string;
  /** What starts ticked: everything, unless the shop's own ticks say otherwise. */
  initial?: string[];
}) {
  const [got, setGot] = useState<Set<string>>(
    new Set(lines.map((l) => l.item).filter((item) => !initial || initial.includes(item))),
  );
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-3">
      <p className="text-sm text-body">
        {note ?? "Everything is ticked. Untick what was missing or substituted with something you won't use."}
      </p>
      <ul className="max-h-[50dvh] space-y-1 overflow-y-auto">
        {lines.map((l) => (
          <li key={l.item}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-white/5">
              <input
                type="checkbox"
                checked={got.has(l.item)}
                onChange={() =>
                  setGot((s) => {
                    const n = new Set(s);
                    if (n.has(l.item)) n.delete(l.item);
                    else n.add(l.item);
                    return n;
                  })
                }
                className="size-5 accent-mint"
              />
              <span className="min-w-0 flex-1 truncate">{l.product?.name ?? l.name}</span>
              <span className="text-xs text-muted">× {l.packs}</span>
            </label>
          </li>
        ))}
      </ul>
      <button
        type="button"
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          await onConfirm([...got]);
          setBusy(false);
        }}
        className="btn-life w-full"
      >
        Put {got.size} {got.size === 1 ? "item" : "items"} away
      </button>
    </div>
  );
}

/**
 * The products saved for an ingredient, one size at a time: the main one first, and
 * another size to add. The list buys whichever size, or mix, costs least.
 */
function ProductSheet({ line, onDone }: { line: ShopLine; onDone: () => void }) {
  const [editing, setEditing] = useState<string | null>(line.product?.url ?? line.saved[0]?.url ?? null);
  const p = line.saved.find((x) => x.url === editing) ?? null;
  return (
    <div className="space-y-3">
      {line.saved.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm text-body">
            Save each size Sainsbury&apos;s sells it in, and the list buys the size or mix that costs least, counting
            what would go off.
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Sizes saved">
            {line.saved.map((x) => (
              <ToggleChip key={x.url} space="life" pressed={editing === x.url} onClick={() => setEditing(x.url)}>
                {x.pack}
              </ToggleChip>
            ))}
            <ToggleChip space="life" pressed={editing === null} onClick={() => setEditing(null)}>
              Another size
            </ToggleChip>
          </div>
        </div>
      )}
      <ProductForm key={editing ?? "new"} line={line} product={p} onDone={onDone} />
    </div>
  );
}

function ProductForm({
  line,
  product: p,
  onDone,
}: {
  line: ShopLine;
  product: SavedProduct | null;
  onDone: () => void;
}) {
  const [url, setUrl] = useState(p?.url ?? "");
  const [name, setName] = useState(p?.name ?? "");
  const saved = p && line.units.includes(p.packUnit) ? p : null;
  const [qty, setQty] = useState(String(saved?.packQty ?? line.defaultPack.qty));
  const [unit, setUnit] = useState<PackUnit>(saved?.packUnit ?? line.defaultPack.unit);
  const [price, setPrice] = useState(p?.pence != null ? (p.pence / 100).toFixed(2) : "");
  const [checked, setChecked] = useState<Set<string>>(new Set(p?.checked ?? []));
  const { pending, run } = useAction();
  const fromSlug = (u: string) => {
    const slug = u.split("?")[0].split("/").pop() ?? "";
    const pack = packFromLink(line.units, u);
    if (pack && line.units.includes(pack.unit)) {
      setQty(String(pack.qty));
      setUnit(pack.unit);
    }
    if (!name)
      setName(
        slug
          .replace(/-/g, " ")
          .replace(/^sainsburys /, "Sainsbury's ")
          .replace(/^\w/, (c) => c.toUpperCase()),
      );
  };
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const pence = parsePrice(price);
        if (pence === undefined) {
          toast("Type the price like 1.75, or leave it empty.", { tone: "error" });
          return;
        }
        const ok = await run(
          () =>
            saveProduct({
              item: line.item,
              url,
              name,
              packQty: Number(qty),
              packUnit: unit,
              pence,
              checked: [...checked] as Tag[],
              wasUrl: p?.url ?? null,
            }),
          "Saved. The list now links straight to it.",
        );
        if (ok) onDone();
      }}
    >
      <ol className="list-decimal space-y-1 pl-5 text-sm text-body">
        <li>
          <a
            href={
              line.link.includes("/product/")
                ? `https://www.sainsburys.co.uk/gol-ui/SearchResults/${encodeURIComponent(line.name)}`
                : line.link
            }
            target="_blank"
            rel="noreferrer noopener"
            className="text-mint underline"
          >
            Search Sainsbury&apos;s
          </a>{" "}
          and open the product you want.
        </li>
        <li>Copy its address from the share menu and paste it here.</li>
      </ol>
      <label className="block">
        <span className="field-label">Product link</span>
        <input
          className="field-input"
          inputMode="url"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            if (e.target.value.includes("/product/")) fromSlug(e.target.value);
          }}
          placeholder="https://www.sainsburys.co.uk/gol-ui/product/…"
          required
        />
      </label>
      <label className="block">
        <span className="field-label">Name</span>
        <input className="field-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={line.name} />
      </label>
      <div className="grid grid-cols-3 gap-2">
        <label className="col-span-1 block">
          <span className="field-label">Pack</span>
          <input
            className="field-input"
            inputMode="decimal"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            required
          />
        </label>
        <label className="col-span-1 block">
          <span className="field-label">Unit</span>
          <select className="field-input" value={unit} onChange={(e) => setUnit(e.target.value as PackUnit)}>
            {line.units.map((u) => (
              <option key={u} value={u}>
                {u === "bulb" ? "bulbs" : u === "each" && line.units.includes("bulb") ? "cloves" : u}
              </option>
            ))}
          </select>
        </label>
        <label className="col-span-1 block">
          <span className="field-label">Price £</span>
          <input
            className="field-input"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="optional"
          />
        </label>
      </div>
      {line.allChecks.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="field-label">I read the label: it has no</legend>
          {line.allChecks.map((c) => (
            <label key={c.tag} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={checked.has(c.tag)}
                onChange={() =>
                  setChecked((s) => {
                    const n = new Set(s);
                    if (n.has(c.tag)) n.delete(c.tag);
                    else n.add(c.tag);
                    return n;
                  })
                }
                className="size-5 accent-mint"
              />
              {c.label}
            </label>
          ))}
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} aria-busy={pending} className="btn-life">
          Save product
        </button>
        {p && (
          <ActionButton
            action={async () => {
              const r = await removeProduct(line.item, p.url);
              if (!r.error) onDone();
              return r;
            }}
            className="btn-soft"
          >
            Forget it
          </ActionButton>
        )}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Fridge and freezer
// ---------------------------------------------------------------------------

export type CookSessionRow = {
  key: string;
  date: string;
  start: number;
  when: string;
  /** Where the Schedule has it. */
  time: number;
  due: boolean;
  note?: string;
  clash: boolean;
  /** Made from cook days already gone when the week was planned. */
  catchUp: boolean;
  cooks: { id: string; name: string; recipe: string; portions: number; freeze: number }[];
};

export function FridgeView({
  start,
  sessions,
  days,
  batches,
  recipes,
}: {
  start: string | null;
  sessions: CookSessionRow[];
  days: { date: string; label: string }[];
  batches: {
    gid: string;
    name: string;
    recipe: string;
    cooked: string;
    remaining: number;
    portions: number;
    location: "fridge" | "freezer";
    eatBy: string;
    late: boolean;
    soon: boolean;
    /** The owner said it is still fine until eatBy, past the rule's day. */
    ownCall: boolean;
    /** The next later day "Still fine until" offers, while there is one. */
    stillFine: { until: string; label: string } | null;
    canFreeze: boolean;
    rice: boolean;
  }[];
  recipes: { key: string; name: string }[];
}) {
  const [extra, setExtra] = useState(false);
  const [rec, setRec] = useState(recipes[0]?.key ?? "");
  const [n, setN] = useState("4");
  const { pending, run } = useAction();
  return (
    <div className="space-y-4">
      {sessions.length > 0 && start && (
        <section className="space-y-2" aria-label="To cook">
          <h2 className="px-1 eyebrow">To cook this week</h2>
          {sessions.map((x) => (
            <CookSession key={x.key} start={start} session={x} days={days} />
          ))}
          <p className="px-1 text-xs text-faint">
            Cooked it takes the ingredients out of the cupboard and puts the portions in the fridge, the later ones in
            the freezer.
          </p>
        </section>
      )}

      <section className="space-y-2" aria-label="Cooked food">
        <h2 className="px-1 eyebrow">Cooked food</h2>
        {batches.length ? (
          <ul className="divide-y divide-white/5 card-life p-0">
            {batches.map((b) => (
              <li key={b.gid} className="space-y-2 p-3">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{b.name}</p>
                    <p className={`text-xs ${b.late ? "text-coral" : b.soon ? "text-sand" : "text-muted"}`}>
                      {b.location === "fridge" ? "Fridge" : "Freezer"} · cooked {b.cooked.toLowerCase()} ·{" "}
                      {b.late
                        ? "past its fridge time: bin it"
                        : b.ownCall
                          ? `your call: fine until ${b.eatBy.toLowerCase()}`
                          : `eat by ${b.eatBy.toLowerCase()}`}
                      {b.rice && b.location === "fridge" ? " (rice: one day)" : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-xl font-bold tabular-nums">
                    {b.remaining}
                    <span className="text-sm font-normal text-muted">/{b.portions}</span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    action={() => setBatch(b.gid, Math.max(0, b.remaining - 1), null)}
                    className="btn-soft px-3 py-1.5 text-xs"
                    label={`One less ${b.name}`}
                  >
                    − 1
                  </ActionButton>
                  <ActionButton
                    action={() => setBatch(b.gid, b.remaining + 1, null)}
                    className="btn-soft px-3 py-1.5 text-xs"
                    disabled={b.remaining >= b.portions}
                    label={`One more ${b.name}`}
                  >
                    + 1
                  </ActionButton>
                  {b.location === "fridge" && b.canFreeze && (
                    <ActionButton
                      action={() => setBatch(b.gid, null, "freezer")}
                      className="btn-soft px-3 py-1.5 text-xs"
                    >
                      Moved to freezer
                    </ActionButton>
                  )}
                  {b.location === "freezer" && (
                    <ActionButton
                      action={() => setBatch(b.gid, null, "fridge")}
                      className="btn-soft px-3 py-1.5 text-xs"
                    >
                      Moved to fridge
                    </ActionButton>
                  )}
                  {b.location === "fridge" && b.stillFine && (b.soon || b.late) && (
                    <ActionButton
                      action={() => setBatchFineUntil(b.gid, b.stillFine!.until)}
                      className="btn-soft px-3 py-1.5 text-xs"
                      confirm={`${FSA_ADVICE} Keep ${b.name} in the plan until ${b.stillFine.label} anyway?`}
                    >
                      Still fine until {b.stillFine.label}
                    </ActionButton>
                  )}
                  {b.ownCall && (
                    <ActionButton
                      action={() => setBatchFineUntil(b.gid, null)}
                      className="btn-soft px-3 py-1.5 text-xs"
                    >
                      Back to its eat-by
                    </ActionButton>
                  )}
                  <ActionButton
                    action={() => uncook(b.gid)}
                    className="px-3 py-1.5 text-xs text-faint hover:text-coral"
                    confirm={`Undo cooking ${b.name}? Its ingredients go back in the cupboard.`}
                  >
                    Undo cook
                  </ActionButton>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card-life text-sm text-muted">Nothing cooked yet. Tap Cooked it after a cook session.</p>
        )}
      </section>

      <section className="space-y-3 card-life">
        <button type="button" onClick={() => setExtra((x) => !x)} className="text-sm text-mint" aria-expanded={extra}>
          {extra ? "Never mind" : "Cooked something off the plan?"}
        </button>
        {extra && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(() => cookExtra(rec, Number(n)), "In the fridge.");
              if (ok) setExtra(false);
            }}
          >
            <label className="min-w-0 flex-1 basis-48">
              <span className="field-label">Recipe</span>
              <select className="field-input" value={rec} onChange={(e) => setRec(e.target.value)}>
                {recipes.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="w-24">
              <span className="field-label">Portions</span>
              <input className="field-input" inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} />
            </label>
            <button type="submit" disabled={pending} aria-busy={pending} className="btn-life">
              Add
            </button>
          </form>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cupboard
// ---------------------------------------------------------------------------

export function CupboardView({
  rows,
}: {
  rows: {
    item: string;
    name: string;
    aisle: string;
    unit: Unit;
    staple: boolean;
    qty: number;
    amount: string | null;
    status: "have" | "low" | "out" | null;
    goodUntil: string | null;
    /** The next pack's date, when another pack still good has a later one. */
    thenUntil: string | null;
    /** How much is past its date, when some of it is still good too. */
    pastAmount: string | null;
    /** How much of it is in the freezer, when some is. */
    frozenAmount: string | null;
    /** Its last good day is today and no cook uses the rest: "Freeze the 300 g of pork mince today". */
    freeze: { qty: number; goodUntil: string; text: string } | null;
    soon: boolean;
    /** Past its date: no list, plan or cost counts it any more. */
    past: boolean;
    known: boolean;
    /** Fresh food with some in: how it keeps now, for the Edit sheet. */
    keeping: Keeps | null;
  }[];
}) {
  const [filter, setFilter] = useState<"have" | "staples" | "all">("have");
  const [edit, setEdit] = useState<(typeof rows)[number] | null>(null);
  const shown = rows.filter((r) =>
    filter === "all" ? true : filter === "staples" ? r.staple : !r.staple && r.qty > 0,
  );
  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-2xl bg-white/5 p-1" role="group" aria-label="Show">
        {(
          [
            ["have", "In stock"],
            ["staples", "Staples"],
            ["all", "Everything"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            aria-pressed={filter === k}
            className={`min-h-10 flex-1 rounded-xl text-sm ${filter === k ? "bg-fern font-semibold" : "text-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {filter === "staples" && (
        <p className="px-1 text-xs text-muted">
          Staples a shop brings count down as you cook, and turn low when they won&apos;t last the week. Mark one low or
          out and it goes on the next list.
        </p>
      )}
      {shown.length ? (
        <ul className="divide-y divide-white/5 card-life p-0">
          {shown.map((r) => (
            <li key={r.item} className="flex min-w-0 items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className={`font-medium ${r.past ? "text-coral" : r.soon ? "text-sand" : ""}`}>{r.name}</p>
                <p className="text-xs text-muted">
                  {r.staple
                    ? `${
                        r.status === "have"
                          ? "Have it"
                          : r.status === "low"
                            ? "Running low"
                            : r.status === "out"
                              ? "Out"
                              : "Not checked"
                      }${r.amount ? ` · about ${r.amount} left` : ""}`
                    : (r.amount ?? "None")}
                  {r.past && !r.pastAmount
                    ? " · past its date: no longer counted"
                    : r.goodUntil
                      ? ` · good until ${r.goodUntil.toLowerCase()}${r.thenUntil ? `, then ${r.thenUntil.toLowerCase()}` : ""}`
                      : ""}
                  {r.soon ? " · use soon" : ""}
                  {r.pastAmount ? ` · ${r.pastAmount} past its date: no longer counted` : ""}
                  {r.frozenAmount ? ` · ${r.frozenAmount} frozen` : ""}
                </p>
                {r.freeze && <p className="text-xs text-sky-300">{r.freeze.text}</p>}
              </div>
              {r.freeze && <FreezeButton item={r.item} name={r.name} freeze={r.freeze} />}
              {r.staple ? (
                <StapleToggle item={r.item} status={r.status} />
              ) : (
                <button type="button" onClick={() => setEdit(r)} className="btn-soft shrink-0 px-3 py-1.5 text-xs">
                  Edit
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="card-life text-sm text-muted">
          {filter === "have" ? "Nothing counted in yet. Confirming a delivery fills this in." : "Nothing here."}
        </p>
      )}
      <Sheet open={edit !== null} onClose={() => setEdit(null)} title={edit ? edit.name : ""}>
        {edit && <StockForm row={edit} onDone={() => setEdit(null)} />}
      </Sheet>
    </div>
  );
}

/**
 * "Freeze it": the rest of a pack on its last good day goes in the freezer, where
 * later cooks find it for free, with a defrost reminder the evening before.
 */
function FreezeButton({
  item,
  name,
  freeze,
}: {
  item: string;
  name: string;
  freeze: { qty: number; goodUntil: string };
}) {
  const { pending, run } = useAction();
  const { qty, goodUntil } = freeze;
  const undo = () => void run(() => freezePack(item, goodUntil, qty, true));
  return (
    <button
      type="button"
      disabled={pending}
      aria-busy={pending}
      aria-label={`Freeze the ${name.toLowerCase()}`}
      onClick={() =>
        void run(() => freezePack(item, goodUntil, qty)).then(
          (ok) =>
            ok &&
            toast("In the freezer. A cook that uses it gets a defrost reminder.", {
              action: { label: "Undo", onClick: undo },
            }),
        )
      }
      className="min-h-9 shrink-0 rounded-lg bg-sky-400/15 px-3 text-xs font-semibold text-sky-300 ring-1 ring-sky-400/30"
    >
      Freeze it
    </button>
  );
}

function StapleToggle({ item, status }: { item: string; status: "have" | "low" | "out" | null }) {
  const { pending, run } = useAction();
  return (
    <div className="flex shrink-0 gap-1" role="group" aria-label="Stock">
      {(["have", "low", "out"] as const).map((s) => (
        <button
          key={s}
          type="button"
          disabled={pending}
          aria-busy={pending}
          aria-pressed={status === s}
          onClick={() => void run(() => markStaple(item, s))}
          className={`min-h-9 rounded-lg px-2.5 text-xs ${status === s ? (s === "have" ? "bg-mint text-primary" : s === "low" ? "bg-sand text-primary" : "bg-coral text-white") : "bg-white/5 text-muted"}`}
        >
          {s === "have" ? "Have" : s === "low" ? "Low" : "Out"}
        </button>
      ))}
    </div>
  );
}

/** How fresh food keeps now, dates as YYYY-MM-DD (keepingNow in keeping.ts). */
type Keeps = {
  frozen: boolean;
  goodUntil: string;
  /** The day food taken out of the freezer is good until: the FSA's 24 hours. */
  defrosted: string;
  latest: string;
  today: string;
  /** Raw meat or fish, whose use-by is a safety date. */
  raw: boolean;
};

/**
 * The Cupboard's Edit sheet: how much is left and, for fresh food, where it is: in
 * the fridge good until a day, or in the freezer. Saving moves every pack to that.
 */
function StockForm({
  row,
  onDone,
}: {
  row: { item: string; unit: Unit; qty: number; keeping: Keeps | null };
  onDone: () => void;
}) {
  const [qty, setQty] = useState(String(Math.round(row.qty * 10) / 10));
  const k = row.keeping;
  const [frozen, setFrozen] = useState(k?.frozen ?? false);
  const [until, setUntil] = useState(k?.goodUntil ?? "");
  const { pending, run } = useAction();
  const changed = k !== null && (frozen !== k.frozen || (!frozen && until !== k.goodUntil));
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(
          () =>
            editStock(
              row.item,
              Math.max(0, Number(qty) || 0),
              changed ? (frozen ? { frozen: true } : { frozen: false, goodUntil: until }) : null,
            ),
          "Updated.",
        );
        if (ok) onDone();
      }}
    >
      <label className="block">
        <span className="field-label">How much is left ({row.unit === "each" ? "count" : row.unit})</span>
        <input
          className="field-input text-lg"
          inputMode="decimal"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
        />
      </label>
      {k && (
        <fieldset className="space-y-2">
          <legend className="field-label">Where it is</legend>
          <div className="flex gap-1 rounded-2xl bg-white/5 p-1" role="group" aria-label="Where it is">
            {(
              [
                [false, "Fridge"],
                [true, "Freezer"],
              ] as const
            ).map(([f, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={frozen === f}
                onClick={() => {
                  setFrozen(f);
                  // Out of the freezer: good for the FSA's 24 hours once defrosted.
                  if (!f && k.frozen) setUntil(k.defrosted);
                }}
                className={`min-h-10 flex-1 rounded-xl text-sm ${frozen === f ? "bg-fern font-semibold" : "text-muted"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {frozen ? (
            <p className="text-xs text-muted">Frozen food keeps: no list or plan counts it as going off.</p>
          ) : (
            <label className="block">
              <span className="field-label">Still fresh until</span>
              <input
                type="date"
                className="field-input"
                min={k.today}
                max={k.latest}
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
              <span className="mt-1 block text-xs text-muted">
                {k.frozen
                  ? "Once defrosted, the Food Standards Agency says eat it within 24 hours."
                  : k.raw
                    ? "Raw meat or fish: never past the use-by on its pack."
                    : "Still good past its date? Pick the day it lasts until."}
              </span>
            </label>
          )}
        </fieldset>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} aria-busy={pending} className="btn-life">
          Save
        </button>
        <button
          type="button"
          disabled={pending}
          aria-busy={pending}
          onClick={async () =>
            (await run(() => setStock([{ item: row.item, qty: 0, good_until: null }], "set"), "Marked as used up.")) &&
            onDone()
          }
          className="btn-soft"
        >
          Used it up
        </button>
      </div>
    </form>
  );
}

/** One cook session: when the Schedule has it, why, what it makes, and a way to move it. */
function CookSession({
  start,
  session: x,
  days,
}: {
  start: string;
  session: CookSessionRow;
  days: { date: string; label: string }[];
}) {
  const [moving, setMoving] = useState(false);
  const { pending, run } = useAction();
  return (
    <div className="space-y-2 card-life p-0">
      <div className="flex flex-wrap items-start justify-between gap-2 px-3 pt-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            {x.when} · {clockOf(x.time)}
          </p>
          {x.note && <p className={`text-xs ${x.clash ? "text-coral" : "text-muted"}`}>{x.note}</p>}
          {x.catchUp && (
            <p className="text-xs text-muted">
              Catch-up: this week was planned after its cook days had gone, so they became this one. Move it if the time
              doesn&apos;t work.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/life/cook?day=${x.date}&at=${x.start}`} className="btn-life px-3 py-1.5 text-xs">
            Open the cook
          </Link>
          <button
            type="button"
            className="btn-soft px-3 py-1.5 text-xs"
            onClick={() => setMoving((m) => !m)}
            aria-expanded={moving}
          >
            {moving ? "Cancel" : "Move"}
          </button>
        </div>
      </div>
      {moving && (
        <div className="px-3">
          <MoveWhen
            key={x.key}
            days={days}
            date={x.date}
            time={x.start}
            pending={pending}
            onMove={(date, at) =>
              void run(
                () => moveCookSession(start, { date: x.date, at: x.start }, { date, at }),
                "Moved. The Schedule and your calendar follow.",
              ).then((ok) => ok && setMoving(false))
            }
          />
        </div>
      )}
      <ul className="divide-y divide-white/5">
        {x.cooks.map((c) => (
          <li key={c.id} className="flex min-w-0 flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <Link
                href={`/life/recipes/${c.recipe}?cook=${encodeURIComponent(c.id)}`}
                className="block font-medium hover:underline"
              >
                {c.name}
              </Link>
              <p className="text-xs text-muted">
                {c.portions} portions{c.freeze ? `, ${c.freeze} to freeze` : ""}
              </p>
            </div>
            <ActionButton
              action={() => cookPlanned(start, c.id)}
              className={x.due ? "btn-life px-4 py-2" : "btn-soft"}
              done={c.freeze ? `In the fridge. Freeze ${c.freeze} once cool.` : "In the fridge."}
            >
              Cooked it
            </ActionButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

function clockOf(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
