import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_RULES, type FoodRules } from "./allergens.ts";
import { ingredient } from "./ingredients.ts";
import { findRecipes, menuStatus } from "./menu.ts";
import { verdict } from "./nutrition.ts";
import { RECIPES, recipe } from "./recipes.ts";

// Made-up rules: no fish, and no leeks because they are not liked.
const food: FoodRules = { ...NO_RULES, rules: [{ tag: "fish", level: "avoid" }], dislikes: ["leek"] };
const owner = { food, hidden: ["steak-chips"], favourites: ["grilled-thighs"] };

test("a recipe is off the menu when the rules block it or the owner hid it, and left out without a count when disliked", () => {
  assert.equal(menuStatus(recipe("lemon-garlic-salmon")!, owner), "off");
  assert.equal(menuStatus(recipe("steak-chips")!, owner), "off");
  assert.equal(menuStatus(recipe("tuscan-chicken")!, owner), "on");
  const disliked = RECIPES.find((r) => verdict(r, food).ok && verdict(r, food).disliked.length);
  assert.ok(disliked, "the made-up dislike leaves a recipe out");
  assert.equal(menuStatus(disliked, owner), "disliked");
});

test("find_recipes returns only what is on the menu, counts the rest, and never says why", () => {
  const all = findRecipes(owner, [], { limit: 20 });
  for (const r of all.recipes) assert.equal(menuStatus(recipe(r.key)!, owner), "on", r.key);
  const off = RECIPES.filter((r) => menuStatus(r, owner) === "off").length;
  assert.equal(all.hidden_count, off);
  assert.ok(!all.recipes.some((r) => r.key === "lemon-garlic-salmon"));
  assert.ok(!JSON.stringify(all).includes("fish"));
});

test("uses and max_minutes narrow by ingredient name and total time", () => {
  const found = findRecipes(owner, [], { uses: "Chicken", maxMinutes: 30, limit: 20 });
  assert.ok(found.recipes.length > 0);
  for (const r of found.recipes) {
    assert.ok(r.total_min <= 30, r.key);
    assert.ok(
      recipe(r.key)!.lines.some((l) => ingredient(l.item).name.toLowerCase().includes("chicken")),
      r.key,
    );
    assert.ok(r.kcal > 0 && r.protein_g > 0, r.key);
  }
  // The Thai green curry has chicken in 30 minutes, and fish sauce: hidden, and counted.
  assert.ok(!found.recipes.some((r) => r.key === "thai-green-curry"));
  assert.ok(found.hidden_count >= 1);
});

test("favourites, then the best rated, come first, and the limit holds between 1 and 20", () => {
  const found = findRecipes(owner, [{ recipe: "jollof", stars: 5 }], { meal: "main", limit: 3 });
  assert.deepEqual(
    found.recipes.slice(0, 2).map((r) => r.key),
    ["grilled-thighs", "jollof"],
  );
  assert.equal(found.recipes.length, 3);
  assert.equal(findRecipes(owner, [], { limit: 99 }).recipes.length, 20);
  assert.equal(findRecipes(owner, [], {}).recipes.length, 8);
});
