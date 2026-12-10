import { test } from "node:test";
import assert from "node:assert/strict";
import { RECIPES } from "./recipes.ts";
import { portionMacros, verdict } from "./nutrition.ts";
import { GROUPS, NO_RULES, TAG_LABELS, type FoodRules, type Tag } from "./allergens.ts";

// The pesto chicken pasta uses a jar of shop pesto, which has cashews and pine nuts.
const pesto = RECIPES.find((r) => r.key === "pesto-chicken")!;
const avoiding = (...tags: Tag[]): FoodRules => ({
  ...NO_RULES,
  rules: tags.map((tag) => ({ tag, level: "avoid" as const })),
});

test("pine nuts are their own tag, outside the nuts group", () => {
  assert.equal(TAG_LABELS["pine-nut"], "pine nuts");
  assert.ok(!GROUPS.nuts.tags.includes("pine-nut"));
});

test("avoiding tree nuts blocks the pesto chicken pasta", () => {
  assert.equal(verdict(pesto, avoiding("tree-nut")).ok, false);
  assert.equal(verdict(pesto, avoiding(...GROUPS.nuts.tags)).ok, false);
});

test("avoiding pine nuts alone blocks it", () => {
  assert.equal(verdict(pesto, avoiding("pine-nut")).ok, false);
});

test("rules that avoid neither tree nuts nor pine nuts allow it", () => {
  assert.equal(verdict(pesto, avoiding("egg", "sesame", "fish")).ok, true);
  assert.equal(verdict(pesto, NO_RULES).ok, true);
});

test("it is renamed, and still about 785 kcal and 53 g protein a portion", () => {
  assert.equal(pesto.name, "Pesto chicken pasta");
  const m = portionMacros(pesto);
  assert.ok(Math.abs(m.kcal - 785) <= 15, `${Math.round(m.kcal)} kcal`);
  assert.ok(Math.abs(m.protein - 53) <= 2, `${Math.round(m.protein)} g protein`);
});
