import assert from "node:assert/strict";
import test from "node:test";
import { closingDate, extractRequirements } from "./extract.ts";
import { closesLabel, closingSoon, postedLabel } from "./next-step.ts";

// ---------------------------------------------------------------- closing date (#127)

test("an advert's closing date is read from the line that names it", () => {
  const advert =
    "About the role\nGraphics work at Example Ltd.\nClosing date: 30 November 2026\nStart date: 1 December 2026";
  assert.equal(extractRequirements(advert).details.closesOn, "2026-11-30");
  assert.equal(extractRequirements("Start date: 1 December 2026").details.closesOn, undefined);
});

test("a closing date may be written several ways, and one with no year takes the next after posting", () => {
  assert.equal(closingDate("Applications close 2026-11-30"), "2026-11-30");
  assert.equal(closingDate("Please apply by 30/11/2026."), "2026-11-30");
  assert.equal(closingDate("Deadline: 3rd of March 2027"), "2027-03-03");
  assert.equal(closingDate("This role closes 30 Nov", "2026-11-10"), "2026-11-30");
  assert.equal(closingDate("This role closes 5 Jan", "2026-11-10"), "2027-01-05");
  assert.equal(closingDate("This role closes 30 Nov"), null, "no year and no posting date");
  assert.equal(closingDate("Deadline: 31/02/2026"), null, "not a real day");
  assert.equal(closingDate("You'll work close to 30 March teams"), null, "no closing words");
});

// ---------------------------------------------------------------- closing soon (#127)

const role = (o: Partial<{ stage: string; interest: number | null; closed_at: string | null; closesOn: string }>) => ({
  stage: o.stage ?? "saved",
  interest: o.interest ?? null,
  closed_at: o.closed_at ?? null,
  details: o.closesOn === undefined ? {} : { closesOn: o.closesOn },
});

test("a saved role still listed that closes in 3 days is closing soon", () => {
  const r = role({ closesOn: "2026-11-19" });
  assert.deepEqual(closingSoon([r], "2026-11-16"), [r]);
});

test("once applied for, closing in 10 days, or no longer listed, it is not", () => {
  assert.deepEqual(closingSoon([role({ stage: "applied", closesOn: "2026-11-19" })], "2026-11-16"), []);
  assert.deepEqual(closingSoon([role({ closesOn: "2026-11-26" })], "2026-11-16"), []);
  assert.deepEqual(
    closingSoon([role({ closed_at: "2026-11-15T10:00:00Z", closesOn: "2026-11-19" })], "2026-11-16"),
    [],
  );
});

test("a new role counts only once marked Want, a closed day has gone, and the soonest comes first", () => {
  const later = role({ stage: "new", interest: 2, closesOn: "2026-11-21" });
  const sooner = role({ closesOn: "2026-11-16" });
  assert.deepEqual(closingSoon([later, sooner], "2026-11-16"), [sooner, later]);
  assert.deepEqual(closingSoon([role({ stage: "new", interest: 1, closesOn: "2026-11-18" })], "2026-11-16"), []);
  assert.deepEqual(closingSoon([role({ closesOn: "2026-11-15" })], "2026-11-16"), []);
  assert.deepEqual(closingSoon([role({})], "2026-11-16"), []);
});

test("a role's closing day reads as a label, marked soon within the week, and gone once passed", () => {
  assert.deepEqual(closesLabel("2026-11-30", "2026-11-16"), { text: "Closes 30 Nov", soon: false });
  assert.deepEqual(closesLabel("2026-11-23", "2026-11-16"), { text: "Closes 23 Nov", soon: true });
  assert.equal(closesLabel("2026-11-15", "2026-11-16"), null);
  assert.equal(closesLabel(undefined, "2026-11-16"), null);
});

test("the posting date reads in days", () => {
  assert.equal(postedLabel("2026-11-16", "2026-11-16"), "Posted today");
  assert.equal(postedLabel("2026-11-15", "2026-11-16"), "Posted yesterday");
  assert.equal(postedLabel("2026-11-13", "2026-11-16"), "Posted 3 days ago");
  assert.equal(postedLabel(null, "2026-11-16"), null);
});
