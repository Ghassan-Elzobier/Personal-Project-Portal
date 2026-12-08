import { test } from "node:test";
import assert from "node:assert/strict";
import type { Leftover } from "../../life/leftovers.ts";
import type { FoodRules } from "../../life/allergens.ts";
import { exampleCurry, food, snapshot } from "../test-snapshot.ts";
import { foodUseToday } from "./food-use-today.ts";

const batch = (over: Partial<Leftover> = {}): Leftover => ({
  gid: "b1",
  recipe: "example-curry",
  name: "Example curry",
  meal: "main",
  left: 1,
  where: "fridge",
  cookedOn: "2026-11-14",
  eatBy: "2026-11-16",
  ownCall: false,
  ...over,
});
const run = (...leftovers: Leftover[]) => foodUseToday.propose(snapshot({ leftovers, food: food() }));
// Made-up rules: egg avoided unless baked.
const noEgg: FoodRules = {
  rules: [{ tag: "egg", level: "avoid", allowForms: ["baked"] }],
  mayContainOk: [],
  dislikes: [],
  avoidTraits: [],
};

test("a fridge batch whose last safe day is today makes a card", () => {
  const card = run(batch());
  assert.equal(card?.text, "Example curry is best eaten today. Have it for a meal, or freeze it?");
  assert.equal(card?.why, "Cooked 14 Nov, it keeps in the fridge until today.");
  assert.deepEqual(card?.actionArgs, { href: "/life/kitchen" });
  assert.equal(card?.subject, "b1:2026-11-16");
});

test("portions are counted, and the owner's own call is named", () => {
  const card = run(batch({ left: 3, ownCall: true, eatBy: "2026-11-16" }));
  assert.match(card!.text, /^3 portions of Example curry are best eaten today\./);
  assert.equal(card?.why, "You said it is still fine until today.");
});

test("the batch with the most portions left comes first", () => {
  assert.deepEqual(run(batch({ gid: "b1" }), batch({ gid: "b2", left: 2 }))?.evidenceIds, ["b2"]);
});

test("food good beyond today, past its day, frozen or eaten stays quiet", () => {
  assert.equal(run(batch({ eatBy: "2026-11-17" })), null, "the day before its last");
  assert.equal(run(batch({ eatBy: "2026-11-15" })), null, "past its day: never suggested");
  assert.equal(run(batch({ where: "freezer", eatBy: null })), null);
  assert.equal(run(batch({ left: 0 })), null);
  assert.equal(foodUseToday.propose(snapshot()), null);
});

test("a dish the food rules allow makes a card", () => {
  const rules: FoodRules = { ...noEgg, rules: [{ tag: "peanut", level: "avoid" }] };
  const card = foodUseToday.propose(snapshot({ leftovers: [batch()], food: food({ rules }) }));
  assert.deepEqual(card?.evidenceIds, ["b1"]);
});

test("a dish that breaks a current food rule is never suggested, and the next one is", () => {
  const plain = { ...exampleCurry, key: "example-rice", lines: [{ item: "chicken-breast", qty: 500 }] };
  const s = (...leftovers: Leftover[]) =>
    foodUseToday.propose(snapshot({ leftovers, food: food({ rules: noEgg, recipes: [exampleCurry, plain] }) }));
  assert.equal(s(batch({ left: 3 })), null, "egg cooked as itself breaks the rule");
  assert.deepEqual(s(batch({ left: 3 }), batch({ gid: "b2", recipe: "example-rice" }))?.evidenceIds, ["b2"]);
  const baked = { ...exampleCurry, lines: [{ item: "egg", qty: 2, form: "baked" as const }] };
  assert.notEqual(
    foodUseToday.propose(snapshot({ leftovers: [batch()], food: food({ rules: noEgg, recipes: [baked] }) })),
    null,
    "a form the rule allows",
  );
});

test("when the food rules or the recipe can't be read, it stays quiet", () => {
  assert.equal(foodUseToday.propose(snapshot({ leftovers: [batch()] })), null, "no rules");
  assert.equal(
    foodUseToday.propose(snapshot({ leftovers: [batch()], food: food({ recipes: [] }) })),
    null,
    "no recipe",
  );
});
