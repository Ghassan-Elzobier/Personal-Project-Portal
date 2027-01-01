import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { connectClaude } from "./connector";
import { ownerDatabase } from "./owner-database";
import { RECIPES } from "../src/lib/life/recipes.ts";

// "No chorizo left, and I have 200 g of butter": Claude puts the kitchen right with
// update_cupboard and update_cooked_food, and the Kitchen page shows it at once and
// after a reload, as if the owner had typed it there.
//
// Each test puts back what the seed had of the food it changes, the staple's mark and
// the cook it logged.

test.describe.configure({ mode: "serial" });
test.setTimeout(150_000);

/** The suite's pinned day is Monday 16 November 2026. */
const TODAY = "2026-11-16";

type Claude = Awaited<ReturnType<typeof connectClaude>>;
type Held = { amount?: number; status?: string; packs?: { amount: number; good_until?: string; frozen?: boolean }[] };
type Updated = { updated: { name: string; before: Held; now: Held }[] };

async function connected(page: Page, request: APIRequestContext, run: (claude: Claude) => Promise<void>) {
  const claude = await connectClaude(page, request);
  try {
    await run(claude);
  } finally {
    await claude.disconnect();
  }
}

async function update(claude: Claude, items: object[]): Promise<Updated["updated"]> {
  const answer = await claude.call("update_cupboard", { items });
  expect(answer.isError, answer.text).toBe(false);
  return (JSON.parse(answer.text) as Updated).updated;
}

const row = (page: Page, name: string) => page.locator("main li").filter({ hasText: name });

test("Claude corrects fresh food, its date and the freezer, and the Cupboard shows it, now and after a reload", async ({
  page,
  request,
}) => {
  const db = await ownerDatabase();
  const read = await db.call<{ packs: { item: string; qty: number; good_until: string | null }[] }>("life_read", {
    p_since: "2026-10-19",
  });
  const had = read.packs.filter((p) => p.item === "chorizo");
  const clear = () =>
    db.call("life_stock", { p_changes: [{ item: "chorizo", qty: 0, good_until: null }], p_mode: "set" });
  await clear();
  try {
    await connected(page, request, async (claude) => {
      const tool = (await claude.tools()).find((t) => t.name === "update_cupboard");
      expect(tool?.annotations.readOnlyHint, "update_cupboard is listed, and writes").toBe(false);
      expect(await claude.instructions()).toContain("update_cupboard");

      // New fresh food has to say how it keeps, and a bad item saves none of the list.
      const undated = await claude.call("update_cupboard", { items: [{ item: "Chorizo", amount: 150, unit: "g" }] });
      expect(undated.isError).toBe(true);
      expect(undated.text).toContain("say how it keeps");
      const mixed = await claude.call("update_cupboard", {
        items: [
          { item: "Chorizo", amount: 150, unit: "g", good_until: "2026-11-18" },
          { item: "No such food", amount: 0 },
        ],
      });
      expect(mixed.isError).toBe(true);
      await page.goto("/life/kitchen?tab=cupboard");
      await expect(row(page, "Chorizo")).toHaveCount(0);

      const [added] = await update(claude, [{ item: "chorizo", amount: 150, unit: "g", good_until: "2026-11-18" }]);
      expect(added).toMatchObject({ name: "Cooking chorizo", before: { amount: 0 }, now: { amount: 150 } });
      await page.reload();
      await expect(row(page, "Chorizo")).toContainText("150 g");
      await expect(row(page, "Chorizo")).toContainText("use soon");

      // Less of it keeps its date; then into the freezer; then none.
      const [less] = await update(claude, [{ item: "Chorizo", amount: 100, unit: "g" }]);
      expect(less.now.packs).toEqual([{ amount: 100, good_until: "2026-11-18" }]);
      const [frozen] = await update(claude, [{ item: "Chorizo", frozen: true }]);
      expect(frozen.now.packs).toEqual([{ amount: 100, frozen: true }]);
      await page.reload();
      await expect(row(page, "Chorizo")).toContainText("100 g");
      await expect(row(page, "Chorizo")).not.toContainText("use soon");
      await update(claude, [{ item: "Chorizo", amount: 0 }]);
      await page.reload();
      await expect(row(page, "Chorizo")).toHaveCount(0);
    });
  } finally {
    await clear();
    if (had.length)
      await db.call("life_stock", {
        p_changes: had.map((p) => ({ item: p.item, qty: p.qty, good_until: p.good_until })),
        p_mode: "add",
      });
  }
});

test("Claude marks a staple out and back, and get_kitchen and the reply agree", async ({ page, request }) => {
  const db = await ownerDatabase();
  const read = await db.call<{ stock: { item: string; qty: number; status: string | null }[] }>("life_read", {
    p_since: "2026-10-19",
  });
  const had = read.stock.find((s) => s.item === "vanilla");
  try {
    await connected(page, request, async (claude) => {
      const [out] = await update(claude, [{ item: "Vanilla extract", status: "out" }]);
      expect(out.now).toEqual({ status: "out" });
      const kitchen = await claude.call("get_kitchen");
      const { cupboard } = JSON.parse(kitchen.text) as { cupboard: { staples: { name: string; status: string }[] } };
      expect(cupboard.staples).toContainEqual({ name: "Vanilla extract", status: "out" });
      const wrong = await claude.call("update_cupboard", { items: [{ item: "Vanilla extract", amount: 0 }] });
      expect(wrong.isError).toBe(true);
      expect(wrong.text).toContain("staple");
    });
  } finally {
    await db.call("life_stock", {
      p_changes: [{ item: "vanilla", status: had?.status ?? null, qty: had?.qty ?? 0 }],
      p_mode: "set",
    });
  }
});

test("Claude bins cooked portions and puts them back, and the Cooked food list follows", async ({ page, request }) => {
  const db = await ownerDatabase();
  await connected(page, request, async (claude) => {
    const batches = async () => {
      const answer = await claude.call("get_kitchen");
      return (JSON.parse(answer.text) as { cooked_food: { batch: string; recipe: string; portions_left: number }[] })
        .cooked_food;
    };
    // A dish not already in the kitchen, cooked today through the database.
    const there = new Set((await batches()).map((b) => b.recipe));
    const dish = RECIPES.find((r) => r.meal === "main" && !there.has(r.name))!;
    await db.call("life_cook", {
      p_recipe: dish.key,
      p_day: TODAY,
      p_portions: 3,
      p_scale: 1,
      p_freeze: 0,
      p_used: [],
    });
    const batch = (await batches()).find((b) => b.recipe === dish.name)!.batch;
    const food = page.getByRole("region", { name: "Cooked food" }).getByRole("listitem").filter({ hasText: dish.name });
    try {
      await page.goto("/life/kitchen?tab=fridge");
      await expect(food).toHaveCount(1);
      const tooMany = await claude.call("update_cooked_food", { batch, portions_left: 4 });
      expect(tooMany.isError).toBe(true);
      const binned = await claude.call("update_cooked_food", { batch, portions_left: 0 });
      expect(binned.isError, binned.text).toBe(false);
      expect(JSON.parse(binned.text)).toMatchObject({ before: { portions_left: 3 }, now: { portions_left: 0 } });
      await page.reload();
      await expect(food).toHaveCount(0);
      const back = await claude.call("update_cooked_food", { batch, portions_left: 2, where: "freezer" });
      expect(JSON.parse(back.text)).toMatchObject({ now: { portions_left: 2, where: "freezer", eat_by: null } });
      expect((await batches()).find((b) => b.batch === batch)?.portions_left).toBe(2);
    } finally {
      await db.call("life_uncook", { p_batch: batch });
    }
  });
});
