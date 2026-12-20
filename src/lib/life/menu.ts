import { ingredient } from "./ingredients.ts";
import { portionMacros, verdict, type Verdict } from "./nutrition.ts";
import type { LifeProfile } from "./profile.ts";
import { RECIPES, type Cuisine, type Meal, type Recipe } from "./recipes.ts";

// The menu: which recipes the owner sees by default. The Recipes page and
// Claude's find_recipes both ask here, so the two always offer the same dishes.

type Owner = Pick<LifeProfile, "food" | "hidden">;

/**
 * on: on the menu. off: blocked by the food rules or hidden by the owner, and
 * counted as hidden. disliked: allowed, but uses something the owner dislikes,
 * so left out without being counted.
 */
export type MenuStatus = "on" | "off" | "disliked";

export function menuStatus(r: Recipe, owner: Owner, v: Verdict = verdict(r, owner.food)): MenuStatus {
  if (!v.ok || owner.hidden.includes(r.key)) return "off";
  return v.disliked.length ? "disliked" : "on";
}

export type RecipeQuery = {
  meal?: Meal;
  cuisine?: Cuisine;
  maxMinutes?: number;
  /** Words matched against ingredient names, such as "chicken". */
  uses?: string;
  limit?: number;
};

export type Found = {
  key: string;
  name: string;
  cuisine: Cuisine;
  meal: Meal;
  kcal: number;
  protein_g: number;
  total_min: number;
  freezes: boolean;
  stars: number | null;
  favourite: boolean;
  check_labels: string[];
  notes: number;
};

/** Recipes on the menu that fit the query, favourites and the best rated first, and how many matched but are off it. */
export function findRecipes(
  owner: Owner & Pick<LifeProfile, "favourites">,
  ratings: readonly { recipe: string; stars: number }[],
  q: RecipeQuery,
  recipes: readonly Recipe[] = RECIPES,
): { recipes: Found[]; hidden_count: number } {
  const words = (q.uses ?? "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  const fits = (r: Recipe) =>
    (!q.meal || r.meal === q.meal) &&
    (!q.cuisine || r.cuisine === q.cuisine) &&
    (q.maxMinutes === undefined || r.totalMin <= q.maxMinutes) &&
    words.every((w) => r.lines.some((l) => ingredient(l.item).name.toLowerCase().includes(w)));
  const found: Found[] = [];
  let hidden = 0;
  for (const r of recipes) {
    if (!fits(r)) continue;
    const v = verdict(r, owner.food);
    const status = menuStatus(r, owner, v);
    if (status === "off") hidden++;
    if (status !== "on") continue;
    const m = portionMacros(r);
    found.push({
      key: r.key,
      name: r.name,
      cuisine: r.cuisine,
      meal: r.meal,
      kcal: Math.round(m.kcal),
      protein_g: Math.round(m.protein),
      total_min: r.totalMin,
      freezes: r.keeps.freezes,
      stars: ratings.find((x) => x.recipe === r.key)?.stars ?? null,
      favourite: owner.favourites.includes(r.key),
      check_labels: v.checks.map((c) => c.item),
      notes: v.notes.length,
    });
  }
  found.sort((a, b) => Number(b.favourite) - Number(a.favourite) || (b.stars ?? 0) - (a.stars ?? 0));
  const limit = Math.min(20, Math.max(1, Math.floor(q.limit ?? 8)));
  return { recipes: found.slice(0, limit), hidden_count: hidden };
}
