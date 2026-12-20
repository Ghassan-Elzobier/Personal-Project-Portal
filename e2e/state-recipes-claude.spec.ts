import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { parseRules } from "../src/lib/life/allergens.ts";
import { ingredient } from "../src/lib/life/ingredients.ts";
import { verdict } from "../src/lib/life/nutrition.ts";
import { recipe } from "../src/lib/life/recipes.ts";
import { connectClaude } from "./connector";
import { ownerDatabase } from "./owner-database";

// Asking Claude "something quick with chicken for tonight?" has to come back with
// dishes from the portal's own recipes that suit the owner's food rules, the same
// menu the Recipes page shows. find_recipes only reads; the food rules here are
// made up and put back afterwards.

test.describe.configure({ mode: "serial" });
test.setTimeout(150_000);

type Claude = Awaited<ReturnType<typeof connectClaude>>;
type Found = {
  recipes: {
    key: string;
    name: string;
    kcal: number;
    protein_g: number;
    total_min: number;
    check_labels: string[];
    page: string;
  }[];
  hidden_count: number;
};

/** Made up: no fish at all. The salmon and the Thai green curry (fish sauce) are off the menu. */
const FOOD = { rules: [{ tag: "fish", level: "avoid" }], mayContainOk: [], dislikes: [], avoidTraits: [] };
const RULES = parseRules(FOOD);

async function connected(page: Page, request: APIRequestContext, run: (claude: Claude) => Promise<void>) {
  const claude = await connectClaude(page, request);
  try {
    await run(claude);
  } finally {
    await claude.disconnect();
  }
}

async function find(claude: Claude, args: object): Promise<Found> {
  const answer = await claude.call("find_recipes", args);
  expect(answer.isError, answer.text).toBe(false);
  return JSON.parse(answer.text) as Found;
}

/** Sets the made-up food rules, with nothing hidden, and returns how to put the profile back. */
async function withRules(run: () => Promise<void>) {
  const db = await ownerDatabase();
  const read = await db.call<{ profile: Record<string, unknown> | null }>("life_read", { p_since: "2026-11-16" });
  const before = read.profile ?? {};
  await db.call("life_save_profile", { p_data: { ...before, food: FOOD, hidden: [] } });
  try {
    await run();
  } finally {
    await db.call("life_save_profile", { p_data: before });
  }
}

test("find_recipes is read-only, and Claude is told to suggest dishes from it", async ({ page, request }) => {
  await connected(page, request, async (claude) => {
    const tool = (await claude.tools()).find((t) => t.name === "find_recipes");
    expect(tool, "find_recipes is one of the tools").toBeTruthy();
    expect(tool!.annotations.readOnlyHint).toBe(true);
    expect(await claude.instructions()).toContain("find_recipes");
  });
});

test("Claude finds only recipes the food rules allow, and counts the rest as hidden like the Recipes page", async ({
  page,
  request,
}) => {
  await withRules(async () => {
    await connected(page, request, async (claude) => {
      const all = await find(claude, { limit: 20 });
      expect(all.recipes.length).toBeGreaterThan(0);
      for (const r of all.recipes) expect(verdict(recipe(r.key)!, RULES).ok, r.key).toBe(true);
      expect(all.recipes.map((r) => r.key)).not.toContain("lemon-garlic-salmon");
      expect(all.hidden_count).toBeGreaterThanOrEqual(2);
      // The rules themselves are never echoed.
      expect(JSON.stringify(all)).not.toMatch(/fish|avoid/i);

      await page.goto("/life/recipes");
      const main = page.locator("main");
      await expect(
        main.getByRole("heading", { name: "Lemon garlic butter salmon with crispy potatoes", exact: true }),
      ).toHaveCount(0);
      await expect(main).toContainText(`${all.hidden_count} recipes are hidden by your food rules or by you.`);
      for (const r of all.recipes) await expect(main.getByRole("heading", { name: r.name, exact: true })).toBeVisible();
    });
  });
});

test("something with chicken in 30 minutes: each has chicken, fits the time, and links to its recipe page", async ({
  page,
  request,
}) => {
  await withRules(async () => {
    await connected(page, request, async (claude) => {
      const found = await find(claude, { uses: "chicken", max_minutes: 30 });
      expect(found.recipes.length).toBeGreaterThan(0);
      expect(found.recipes.map((r) => r.key)).not.toContain("thai-green-curry");
      expect(found.hidden_count).toBeGreaterThanOrEqual(1);
      for (const r of found.recipes) {
        expect(r.total_min, r.key).toBeLessThanOrEqual(30);
        const lines = recipe(r.key)!.lines;
        expect(
          lines.some((l) => ingredient(l.item).name.toLowerCase().includes("chicken")),
          r.key,
        ).toBe(true);
        expect(r.kcal, r.key).toBeGreaterThan(0);
        expect(r.protein_g, r.key).toBeGreaterThan(0);
        expect(r.page, r.key).toMatch(new RegExp(`/life/recipes/${r.key}$`));
      }
      const first = found.recipes[0];
      await page.goto(new URL(first.page).pathname);
      await expect(page.getByRole("heading", { level: 1, name: first.name })).toBeVisible();
    });
  });
});
