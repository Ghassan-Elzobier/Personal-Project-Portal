import { test } from "node:test";
import assert from "node:assert/strict";
import { opensInStore, shopControls, shopPhase, type SavedTicks, type ShopControls } from "./shop-phase.ts";

const ticked = (via?: "store" | "online"): SavedTicks => ({ ticked: ["onion"], missing: [], via });

test("a delivered shop with ticks saved via store is delivered: Undo delivery, no Done shopping or Shop in store", () => {
  const phase = shopPhase({ trip: false, ordered: false, delivered: true, inStore: opensInStore(ticked("store")) });
  assert.deepEqual(phase, { kind: "delivered" });
  const c = shopControls(phase);
  assert.equal(c.line, "delivered");
  assert.equal(c.basket, false);
  assert.equal(c.undoDelivery, true);
  assert.equal(c.doneShopping, false);
  assert.equal(c.shopInStore, false);
});

test("ticks open the list the way they were made, and with none it opens on the links", () => {
  assert.equal(opensInStore({ ticked: [], missing: [] }), false);
  assert.equal(opensInStore({ ticked: [], missing: [], via: "store" }), false);
  assert.equal(opensInStore(ticked()), true);
  assert.equal(opensInStore(ticked("store")), true);
  assert.equal(opensInStore({ ticked: [], missing: ["onion"], via: "store" }), true);
  assert.equal(opensInStore(ticked("online")), false);
});

// Every combination of trip, ordered, delivered and the saved ticks' way, and what the card shows.
const SAVED: [string, SavedTicks][] = [
  ["no ticks", { ticked: [], missing: [] }],
  ["ticked, no via", ticked()],
  ["ticked via store", ticked("store")],
  ["ticked via online", ticked("online")],
];

type Want = Pick<ShopControls, "line" | "basket"> & { on: (keyof Omit<ShopControls, "line" | "basket">)[] };

function expected(trip: boolean, ordered: boolean, delivered: boolean, inStore: boolean): Want {
  if (delivered) return { line: "delivered", basket: false, on: ["undoDelivery"] };
  if (trip)
    return { line: inStore ? "in-store" : "trip", basket: inStore, on: ["doneShopping", "shopInStore", "move"] };
  if (ordered) return { line: "ordered", basket: false, on: ["deliveryArrived", "notOrderedYet"] };
  if (inStore) return { line: "in-store", basket: true, on: ["doneShopping", "shopInStore"] };
  return { line: "links", basket: false, on: ["shopInStore", "order", "deliveryArrived"] };
}

const BUTTONS = [
  "doneShopping",
  "shopInStore",
  "move",
  "order",
  "deliveryArrived",
  "notOrderedYet",
  "undoDelivery",
] as const;

for (const trip of [false, true])
  for (const ordered of [false, true])
    for (const delivered of [false, true])
      for (const [label, saved] of SAVED)
        for (const toggled of [false, true])
          test(`${trip ? "a fresh week's shop" : "a batch week"}${ordered ? ", ordered" : ""}${delivered ? ", delivered" : ""}, ${label}${toggled ? ", switch flipped" : ""}`, () => {
            const inStore = opensInStore(saved) !== toggled;
            const c = shopControls(shopPhase({ trip, ordered, delivered, inStore }));
            const want = expected(trip, ordered, delivered, inStore);
            assert.equal(c.line, want.line);
            assert.equal(c.basket, want.basket);
            for (const b of BUTTONS) assert.equal(c[b], want.on.includes(b), b);
          });

test("a delivered shop never shows the basket, however the switch stands", () => {
  for (const trip of [false, true])
    for (const ordered of [false, true])
      for (const inStore of [false, true]) {
        const c = shopControls(shopPhase({ trip, ordered, delivered: true, inStore }));
        assert.equal(c.basket, false);
        assert.equal(c.doneShopping, false);
      }
});
