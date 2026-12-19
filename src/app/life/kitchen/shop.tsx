"use client";

import { useCallback, useState, useTransition, type ReactNode } from "react";
import { toast } from "@/components/toaster";
import type { Tag } from "@/lib/life/allergens";
import { aislesToVisit, basketProgress, pounds, shopGroups, toggle } from "@/lib/life/basket";
import { opensInStore, shopControls, shopPhase } from "@/lib/life/shop-phase";
import type { Aisle, PackUnit } from "@/lib/life/ingredients";
import { parsePrice, smartList, toAdd } from "@/lib/life/order";
import { packFromLink } from "@/lib/life/pack";
import {
  confirmDelivery,
  confirmTrip,
  markOrdered,
  moveShop,
  removeProduct,
  saveProduct,
  setStock,
  tickShop,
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
}: ShopViewProps) {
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
  // Until it is tapped it follows the ticks, the ones still waiting to send included,
  // so a reload straight after a tick in store opens in store again.
  const [chosen, setInStore] = useState<boolean | null>(null);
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
  const fromTicks = opensInStore(basket);
  // Once open in store it stays so, even when the last tick is undone.
  if (chosen === null && fromTicks) setInStore(true);
  const inStore = chosen ?? fromTicks;
  const show = shopControls(shopPhase({ trip: !!trip, ordered: !!ordered, delivered: !!delivered, inStore }));
  const basketMode = show.basket;
  // A line the server moved on comes back at once on "Found it", before the page catches up.
  const { buying, gone, covered, byAisle } = shopGroups(lines, aisles, notFound ?? [], basket.missing, next ?? null);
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
        <ShopSummary
          trip={trip}
          total={total}
          items={buying.length}
          line={show.line}
          next={next ?? null}
          ordered={ordered}
          orderedTotal={orderedTotal ?? null}
          delivered={delivered}
          deliveryDay={deliveryDay}
        />
        <div className="flex flex-wrap gap-2">
          {show.doneShopping && (
            <button type="button" onClick={() => setArrive(true)} className="btn-life" disabled={!buying.length}>
              Done shopping
            </button>
          )}
          {show.shopInStore && (
            <button type="button" onClick={() => setInStore(!inStore)} className="btn-soft" aria-pressed={basketMode}>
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
        <ShopHint unpicked={!basketMode && open ? unpicked : 0} estimated={total.estimated} />
      </div>

      {unchecked.length > 0 && !delivered && <HaveThese items={unchecked} />}

      {(basketMode || (open && buying.length > 0)) && (
        <BasketBar
          basketMode={basketMode}
          buying={buying}
          aisles={aisles}
          basket={basket}
          budgetPence={budgetPence ?? null}
          weekLeftPence={weekLeftPence ?? null}
          trip={!!trip}
          waiting={waiting}
          mark={mark}
        />
      )}

      {basketMode ? (
        <StoreAisles groups={byAisle} ticked={basket.ticked} early={trip?.early ?? []} mark={mark} />
      ) : (
        <OnlineAisles
          groups={byAisle}
          ticked={basket.ticked}
          early={trip?.early ?? []}
          open={open}
          mark={mark}
          onPick={setPick}
        />
      )}

      {gone.length > 0 && <NotFound gone={gone} mark={mark} />}

      {covered.length > 0 && <HaveAlready covered={covered} />}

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

type ShopViewProps = {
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
};

/** The shop's title, what it costs against the budget, and what to do next. */
function ShopSummary({
  trip,
  total,
  items,
  line,
  next,
  ordered,
  orderedTotal,
  delivered,
  deliveryDay,
}: {
  trip: ShopViewProps["trip"];
  total: ShopViewProps["total"];
  /** Lines still to buy. */
  items: number;
  line: ReturnType<typeof shopControls>["line"];
  next: string | null;
  ordered: string | null;
  orderedTotal: string | null;
  delivered: string | null;
  deliveryDay: string;
}) {
  return (
    <>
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
          Its time has gone. Move it to when you&apos;ll shop: the cooks and meals that need its food move to after it.
        </p>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-2xl font-bold tabular-nums">
          {total.estimated ? "≈ " : ""}
          {total.price}
        </p>
        <p className="text-sm text-muted tabular-nums">
          {total.packs} packs · {items} items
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
          }[line]
        }
      </p>
    </>
  );
}

/** Why a link opens a search, or what a ≈ price means. */
function ShopHint({ unpicked, estimated }: { unpicked: number; estimated: boolean }) {
  return unpicked > 0 ? (
    <p className="text-xs text-faint">
      {unpicked === 1
        ? "1 item has no product yet, so its link opens a search."
        : `${unpicked} items have no product yet, so their links open a search.`}{" "}
      Pick a product once and the link goes straight to it every week.
    </p>
  ) : (
    estimated && (
      <p className="text-xs text-faint">Prices marked ≈ are typical ones until you pick the product and its price.</p>
    )
  );
}

/** What the shop didn't have, and the shop it moved to, with Found it to bring it back. */
function NotFound({ gone, mark }: { gone: { line: ShopLine; to: string | null }[]; mark: Mark }) {
  return (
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
  );
}

/** The lines the kitchen has enough of already. */
function HaveAlready({ covered }: { covered: ShopLine[] }) {
  return (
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
  );
}

type Mark = (item: string, to: "got" | "missing" | "open") => void;
type Group = { aisle: Aisle; lines: ShopLine[] };

/** The sticky running total: what is in the basket or trolley, against the shop's and the week's money. */
function BasketBar({
  basketMode,
  buying,
  aisles,
  basket,
  budgetPence,
  weekLeftPence,
  trip,
  waiting,
  mark,
}: {
  basketMode: boolean;
  buying: ShopLine[];
  aisles: Aisle[];
  basket: Ticks;
  budgetPence: number | null;
  weekLeftPence: number | null;
  /** A fresh week's shop, done with Done shopping rather than an order. */
  trip: boolean;
  waiting: boolean;
  mark: Mark;
}) {
  const progress = basketProgress(buying, basket.ticked, basket.missing, budgetPence);
  const visit = aislesToVisit(buying, aisles, basket.missing);
  const upNext = toAdd(buying, basket.ticked, basket.missing)[0] ?? null;
  return (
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
  );
}

/** One aisle of the list: its heading and its lines in a card. */
function AisleSection({ aisle, children }: { aisle: Aisle; children: ReactNode }) {
  return (
    <section className="space-y-2" aria-label={aisle}>
      <h2 className="px-1 eyebrow">{aisle}</h2>
      <ul className="divide-y divide-white/5 card-life p-0">{children}</ul>
    </section>
  );
}

/** Shopping in store: tick each line as it goes in the basket, or mark it not found. */
function StoreAisles({
  groups,
  ticked,
  early,
  mark,
}: {
  groups: Group[];
  ticked: string[];
  early: string[];
  mark: Mark;
}) {
  return groups.map(({ aisle, lines }) => (
    <AisleSection key={aisle} aisle={aisle}>
      {lines.map((l) => {
        const got = ticked.includes(l.item);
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
                  {early.includes(l.item) ? ` · wanted ${l.firstUse}` : ""}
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
    </AisleSection>
  ));
}

/** Shopping online: each line opens on Sainsbury's and goes in the trolley, with its product to pick. */
function OnlineAisles({
  groups,
  ticked,
  early,
  open,
  mark,
  onPick,
}: {
  groups: Group[];
  ticked: string[];
  early: string[];
  /** Not ordered or delivered yet, so lines still tick. */
  open: boolean;
  mark: Mark;
  onPick: (line: ShopLine) => void;
}) {
  return groups.map(({ aisle, lines }) => (
    <AisleSection key={aisle} aisle={aisle}>
      {lines.map((l) => {
        // In the trolley: opened from the list, and saved, so it survives going to Sainsbury's and back.
        const got = ticked.includes(l.item);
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
                {l.staple ? "Running low" : `${l.need} needed${l.have ? `, ${l.have} in` : ""}`} · {l.pack} packs ·{" "}
                {l.estimate ? "≈" : ""}
                {l.price}
                {l.spare ? ` · ${l.spare}` : ""}
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                {early.includes(l.item) && <Chip tone="sand">Wanted {l.firstUse}, before this shop</Chip>}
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
              onClick={() => onPick(l)}
              className="min-h-11 shrink-0 px-2 text-xs text-mint hover:underline"
            >
              {l.product ? "Product" : "Pick"}
            </button>
          </li>
        );
      })}
    </AisleSection>
  ));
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
