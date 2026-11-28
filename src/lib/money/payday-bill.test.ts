import { test } from "node:test";
import assert from "node:assert/strict";
import { shareOut } from "./allocate.ts";
import { budgetView, type BudgetData, type Goal } from "./budget.ts";
import { forecast } from "./forecast.ts";
import { goalBillId, withOngoing } from "./ongoing.ts";
import { dueBefore, type Bill } from "./recurring.ts";

// Made-up money. Pay of £1,550 lands on the 15th (or the working day before): 15 Jan,
// 15 Feb 2027. A £200 monthly bill is due on the 15th too, the same day as the pay.
const PAYDAY = "2027-01-15";

const bill = (o: Partial<Bill> = {}): Bill => ({
  id: 7,
  ident: "example-energy",
  merchantKey: "example-energy",
  bandPence: null,
  name: "Example Energy",
  cadence: "monthly",
  anchorOn: "2026-11-15",
  expectedPence: 20_000,
  variable: false,
  category: null,
  status: "active",
  addedBy: "engine",
  createdAt: "",
  lastPaidOn: "2026-12-15",
  lastPence: 20_000,
  ...o,
});

const data = (o: Partial<BudgetData> = {}): BudgetData => ({
  balancePence: 50_000,
  allowancePence: 0,
  bufferPence: 0,
  bufferFrom: null,
  paydayRule: "day-15",
  firstPayday: null,
  categories: [],
  unsortedWeek: 0,
  unsortedLastWeek: 0,
  planned: [],
  bills: [bill()],
  income: [{ fromOn: "2027-01-01", pence: 155_000, grossYearPence: null }],
  lastPay: null,
  goals: [],
  ...o,
});

test("a bill due on payday comes out of that payday's share-out, not safe-to-spend the day before", () => {
  const v = budgetView(data(), "2027-01-14");
  assert.equal(v.payday, PAYDAY);
  assert.deepEqual(v.stillToPay, []);
  assert.equal(v.safe, 50_000);
  assert.equal(shareOut(data(), PAYDAY, 155_000).commitments, 20_000);
});

test("dueBefore stops the day before payday, and still counts a late bill", () => {
  assert.deepEqual(dueBefore(bill(), "2027-01-04", PAYDAY), []);
  const late = bill({ lastPaidOn: "2026-11-15" });
  assert.deepEqual(dueBefore(late, "2027-01-04", PAYDAY), ["2026-12-15"]);
  const v = budgetView(data({ bills: [late] }), "2027-01-04");
  assert.deepEqual(v.stillToPay, [{ key: "bill-7", name: "Example Energy", pence: 20_000, on: "2026-12-15" }]);
  assert.equal(v.safe, 30_000);
});

test("with pay landed early, a bill on the payday just paid stays in safe-to-spend", () => {
  const early = data({ balancePence: 205_000, lastPay: { day: "2027-01-13", pence: 155_000 } });
  const v = budgetView(early, "2027-01-13");
  assert.equal(v.payday, "2027-02-15");
  assert.deepEqual(
    v.stillToPay.map((c) => [c.on, c.pence]),
    [[PAYDAY, 20_000]],
  );
  assert.equal(v.safe, 185_000);
});

test("a regular cost that starts when it fits, on a payday, counts once: in the share-out", () => {
  const gym: Goal = {
    id: 3,
    name: "Example gym",
    kind: "recurring",
    targetPence: null,
    dueOn: null,
    repeatsYearly: false,
    held: "account",
    savedPence: 0,
    savedOn: "2027-01-01",
    aprBp: null,
    paymentPence: null,
    merchantKey: null,
    category: null,
    position: 1,
    status: "active",
    addedBy: "owner",
    movedPence: 0,
    spentPence: 0,
    regular: {
      costPence: 10_000,
      cadence: "monthly",
      setupPence: null,
      replacesMerchantKey: null,
      replaceOverlap: false,
      startOn: null,
      weekday: null,
      estimated: false,
      billId: null,
      payments: [],
    },
  };
  const out = withOngoing(data({ bills: [], goals: [gym] }), "2027-01-04");
  const made = out.bills!.find((b) => b.id === goalBillId(gym))!;
  assert.equal(made.anchorOn, PAYDAY);
  assert.deepEqual(budgetView(out, "2027-01-04").stillToPay, []);
  assert.equal(shareOut(out, PAYDAY, 155_000).commitments, 10_000);
});

test("the forecast still nets a bill on payday against that day's pay, once", () => {
  const f = forecast(data(), "2027-01-14")!;
  const day = (d: string) => f.points.find((p) => p.day === d)!.pence;
  assert.equal(day("2027-01-14"), 50_000);
  assert.equal(day(PAYDAY), 50_000 + 155_000 - 20_000);
});
