// Where a shop is, worked out once from its flags, and what the shop card shows for
// it: the instruction line, the buttons and whether the tick-as-you-go list is up.
// Delivered always wins, so a shop that is over never opens in shopping mode again.
// No imports, so the phone's shop card can use it. Pure, so it is tested.

/** A shop's ticks as saved: what is in the basket or trolley, what the shop didn't have, and which way. */
export type SavedTicks = { ticked: string[]; missing: string[]; via?: "store" | "online" };

export type ShopPhase =
  /** In the kitchen: nothing left to do but undo it. */
  | { kind: "delivered" }
  /** A batch week's order is placed on Sainsbury's, waiting for the van. */
  | { kind: "ordered" }
  /** A batch week being shopped in store, ticked as it goes in the basket. */
  | { kind: "in-store" }
  /** A batch week still to order, item by item from the links. */
  | { kind: "links" }
  /** One shop of a fresh week, in store or from the links. */
  | { kind: "trip"; inStore: boolean };

export type ShopFlags = {
  /** One shop of a fresh week, rather than a batch week's delivery. */
  trip: boolean;
  ordered: boolean;
  delivered: boolean;
  /** The card's Shop in store switch, as it stands on the phone. */
  inStore: boolean;
};

export function shopPhase({ trip, ordered, delivered, inStore }: ShopFlags): ShopPhase {
  if (delivered) return { kind: "delivered" };
  if (trip) return { kind: "trip", inStore };
  // An order placed online is waiting for the van, whichever way its ticks were made.
  if (ordered) return { kind: "ordered" };
  return inStore ? { kind: "in-store" } : { kind: "links" };
}

/** Ticks open the list the way they were made; with none, it opens on the links. */
export function opensInStore(saved: SavedTicks): boolean {
  return saved.ticked.length + saved.missing.length > 0 && saved.via !== "online";
}

export type ShopControls = {
  /** Which instruction the card's status line gives. */
  line: "in-store" | "trip" | "delivered" | "ordered" | "links";
  /** The tick-as-you-go list, the basket total and the aisles to visit, rather than the links. */
  basket: boolean;
  doneShopping: boolean;
  /** The Shop in store / Use the links switch. */
  shopInStore: boolean;
  move: boolean;
  /** I've ordered it. */
  order: boolean;
  deliveryArrived: boolean;
  notOrderedYet: boolean;
  undoDelivery: boolean;
};

const NONE: Omit<ShopControls, "line" | "basket"> = {
  doneShopping: false,
  shopInStore: false,
  move: false,
  order: false,
  deliveryArrived: false,
  notOrderedYet: false,
  undoDelivery: false,
};

export function shopControls(phase: ShopPhase): ShopControls {
  switch (phase.kind) {
    case "delivered":
      return { ...NONE, line: "delivered", basket: false, undoDelivery: true };
    case "ordered":
      return { ...NONE, line: "ordered", basket: false, deliveryArrived: true, notOrderedYet: true };
    case "in-store":
      return { ...NONE, line: "in-store", basket: true, doneShopping: true, shopInStore: true };
    case "links":
      return { ...NONE, line: "links", basket: false, shopInStore: true, order: true, deliveryArrived: true };
    case "trip":
      return {
        ...NONE,
        line: phase.inStore ? "in-store" : "trip",
        basket: phase.inStore,
        doneShopping: true,
        shopInStore: true,
        move: true,
      };
    default: {
      const unhandled: never = phase;
      throw new Error(`No controls for shop phase '${JSON.stringify(unhandled)}'`);
    }
  }
}
