import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays } from "../dates/week.ts";
import { recipe } from "./recipes.ts";
import { LONG_HALF_LIFE_DAYS, tiredOf, varietyOn, type Had } from "./variety.ts";

// The slower memory beside a week's satiation: a dish that keeps coming back every
// other week is still felt when its turn comes round again.

const ON = "2026-11-22";
const had = (recipeKey: string, ...daysBefore: number[]): Had[] =>
  daysBefore.map((n) => ({ date: addDays(ON, -n), recipe: recipeKey }));

test("the slower memory halves every four weeks", () => {
  const v = varietyOn(had("bolognese", LONG_HALF_LIFE_DAYS), ON);
  assert.ok(Math.abs(v.long.bolognese - 0.5) < 1e-9, `${v.long.bolognese}`);
});

test("a dish had three times a fortnight ago still costs about three quarters of a point, and more than one had a month ago", () => {
  const r = recipe("bolognese")!;
  const points = (h: Had[]) => tiredOf(varietyOn(h, ON), r);
  const fortnight = points(had("bolognese", 15, 16, 17));
  assert.ok(fortnight > 0.6 && fortnight < 0.9, `${fortnight}`);
  assert.ok(points(had("bolognese", 29, 30, 31)) < fortnight);
});
