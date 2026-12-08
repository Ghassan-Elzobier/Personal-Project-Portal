// An empty, made-up snapshot for Compass's tests: every part missing, mid-morning on
// a Monday. Each test fills in only what its signal reads.

import { NO_RULES } from "../life/allergens.ts";
import type { Recipe } from "../life/recipes.ts";
import type { Snapshot } from "./types.ts";

export const TODAY = "2026-11-16"; // a Monday

export function snapshot(over: Partial<Snapshot> = {}): Snapshot {
  return {
    today: TODAY,
    now: 10 * 60,
    attention: null,
    money: null,
    study: null,
    gym: null,
    leftovers: null,
    food: null,
    lab: null,
    ...over,
  };
}

export const attention = (over: Partial<NonNullable<Snapshot["attention"]>> = {}): Snapshot["attention"] => ({
  blocked: [],
  reviewsDue: 0,
  jobs: null,
  ...over,
});

/** A made-up recipe for the food tests: chicken and rice, with egg cooked as itself. */
export const exampleCurry: Recipe = {
  key: "example-curry",
  name: "Example curry",
  blurb: "A made-up curry for tests.",
  cuisine: "Indian",
  meal: "main",
  portions: 4,
  lines: [
    { item: "chicken-breast", qty: 500 },
    { item: "egg", qty: 2 },
  ],
  steps: ["Cook it."],
  activeMin: 20,
  totalMin: 40,
  kit: ["hob"],
  keeps: { fridgeDays: 2, freezes: true },
  spice: 1,
  tags: ["classic"],
};

export const food = (over: Partial<NonNullable<Snapshot["food"]>> = {}): Snapshot["food"] => ({
  rules: NO_RULES,
  recipes: [exampleCurry],
  ...over,
});
