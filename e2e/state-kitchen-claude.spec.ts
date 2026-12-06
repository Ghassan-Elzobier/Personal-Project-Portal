import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { connectClaude } from "./connector";
import { ownerDatabase } from "./owner-database";

// Asking Claude "what do I need from the shop?" or "what's left to use up?" has to
// give the Kitchen page's own answer: the same items and total as the Shop tab,
// the same In stock rows as the Cupboard tab, and for each what the cooks still to
// come will use. get_kitchen only reads, so the page is the same after it.

test.describe.configure({ mode: "serial" });
test.setTimeout(150_000);

/** The suite's pinned day is Monday 16 November 2026. Its meal week runs Sunday 15th to Saturday 21st. */
const THIS_WEEK = "2026-11-15";
const NEXT_WEEK = "2026-11-22";

type Claude = Awaited<ReturnType<typeof connectClaude>>;
type Plans = { plans: { start: string; data: unknown }[] | null };
type Item = { name: string; product?: string; packs: number };
type List = { day: string; total: string; total_is_estimate?: boolean; aisles: { aisle: string; items: Item[] }[] };
type Kitchen = {
  shop: (List & { kind: "one delivery" }) | { kind: "shops"; to_do: List[] } | { message: string; page: string };
  cupboard: {
    in_stock: {
      name: string;
      amount: string;
      good_until: string | null;
      use_soon?: boolean;
      still_to_use: { this_week: string | null; next_week: string | null };
      spare: boolean;
    }[];
    staples: { name: string; status: string }[];
  };
  page: string;
};

async function connected(page: Page, request: APIRequestContext, run: (claude: Claude) => Promise<void>) {
  const claude = await connectClaude(page, request);
  try {
    await run(claude);
  } finally {
    await claude.disconnect();
  }
}

async function kitchen(claude: Claude, args: object = {}): Promise<Kitchen> {
  const answer = await claude.call("get_kitchen", args);
  expect(answer.isError, answer.text).toBe(false);
  return JSON.parse(answer.text) as Kitchen;
}

/** The saved plan of the meal week starting `start`, or null, read as the owner, and a way to put it back. */
async function savedPlan(start: string) {
  const db = await ownerDatabase();
  const read = await db.call<Plans>("life_read", { p_since: "2026-10-19" });
  const plan = (read.plans ?? []).find((p) => p.start === start)?.data ?? null;
  return { plan, putBack: () => db.call("life_save_plan", { p_start: start, p_data: plan }) };
}

/** "Wednesday's shop", as the Shop tab titles a fresh week's shop. */
const tripTitle = (date: string) =>
  `${new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })}'s shop`;

test("get_kitchen is read-only, and Claude is told to use it for shopping", async ({ page, request }) => {
  await connected(page, request, async (claude) => {
    const tool = (await claude.tools()).find((t) => t.name === "get_kitchen");
    expect(tool, "get_kitchen is one of the tools").toBeTruthy();
    expect(tool!.annotations.readOnlyHint).toBe(true);
    expect(await claude.instructions()).toContain("call get_kitchen");
  });
});

test("the shop list Claude reads is the Shop tab's, and reading it changes nothing", async ({ page, request }) => {
  const saved = await savedPlan(THIS_WEEK);
  await connected(page, request, async (claude) => {
    try {
      let read = await kitchen(claude);
      if ("message" in read.shop) {
        const planned = await claude.call("plan_meal_week", {});
        expect(planned.isError, planned.text).toBe(false);
        read = await kitchen(claude);
      }
      expect(read.page).toMatch(/\/life\/kitchen$/);

      await page.goto("/life/kitchen?tab=shop");
      const before = await page.locator("main").innerText();
      const shop = read.shop;
      const lists: { list: List; at: ReturnType<Page["locator"]> }[] =
        "message" in shop
          ? []
          : shop.kind === "one delivery"
            ? [{ list: shop, at: page.locator("main") }]
            : shop.to_do.map((list) => ({
                list,
                at: page.getByRole("region", { name: tripTitle(list.day), exact: true }),
              }));
      expect(lists.length, "the planned week has a shop to do").toBeGreaterThan(0);
      const items = lists.flatMap((l) => l.list.aisles.flatMap((a) => a.items));
      expect(items.length, "the list has something to buy").toBeGreaterThan(0);

      for (const { list, at } of lists) {
        await expect(at.getByText(`${list.total_is_estimate ? "≈ " : ""}${list.total}`, { exact: true })).toBeVisible();
        for (const a of list.aisles) {
          const aisle = at.getByRole("region", { name: a.aisle, exact: true });
          for (const i of a.items) await expect(aisle).toContainText(`${i.product ?? i.name} × ${i.packs}`);
        }
      }

      // Read again, then the page is just as it was.
      await kitchen(claude);
      await page.reload();
      expect(await page.locator("main").innerText()).toBe(before);
    } finally {
      await saved.putBack();
    }
  });
});

test("with no plan for the week asked for, Claude is told to plan it on Meals first, not an error", async ({
  page,
  request,
}) => {
  const saved = await savedPlan(NEXT_WEEK);
  const db = await ownerDatabase();
  await db.call("life_save_plan", { p_start: NEXT_WEEK, p_data: null });
  try {
    await connected(page, request, async (claude) => {
      const read = await kitchen(claude, { week: "next" });
      expect(read.shop).toEqual({
        message: "Next meal week has no plan yet. Plan it on Meals first, and the shopping list builds itself.",
        page: expect.stringMatching(/\/life\?week=next$/),
      });
    });
  } finally {
    await saved.putBack();
  }
});

test("the cupboard Claude reads is the In stock view, and food nothing still to come uses reads as spare", async ({
  page,
  request,
}) => {
  const db = await ownerDatabase();
  // BBQ sauce is in no recipe, so no cook or meal can use it: it is always spare.
  const set = (qty: number, goodUntil: string) =>
    db.call("life_stock", { p_changes: [{ item: "bbq-sauce", qty, good_until: goodUntil }], p_mode: "set" });
  const saved = await savedPlan(THIS_WEEK);
  await set(250, "2026-11-17");
  try {
    await connected(page, request, async (claude) => {
      // A planned week, so "nothing needed" is said against real cooks still to come.
      if (!saved.plan) {
        const planned = await claude.call("plan_meal_week", {});
        expect(planned.isError, planned.text).toBe(false);
      }
      const read = await kitchen(claude);
      const sauce = read.cupboard.in_stock.find((r) => r.name === "BBQ sauce");
      expect(sauce).toMatchObject({
        amount: "250 g",
        good_until: "2026-11-17",
        use_soon: true,
        spare: true,
      });
      expect(sauce!.still_to_use.this_week).toBeNull();
      expect(["not planned", null]).toContain(sauce!.still_to_use.next_week);
      // Something spoken for is never called spare.
      for (const r of read.cupboard.in_stock)
        if (r.spare) {
          expect(r.still_to_use.this_week, r.name).toBeNull();
          expect(["not planned", null], r.name).toContain(r.still_to_use.next_week);
        }

      // The same items, in the same order, with the same amounts as the Cupboard tab's In stock view.
      await page.goto("/life/kitchen?tab=cupboard");
      await expect(page.getByRole("button", { name: "In stock" })).toHaveAttribute("aria-pressed", "true");
      const rows = page.locator("main li").filter({ has: page.getByRole("button", { name: "Edit" }) });
      await expect(rows).toHaveCount(read.cupboard.in_stock.length);
      for (const [i, r] of read.cupboard.in_stock.entries()) {
        await expect(rows.nth(i).locator("p").first()).toHaveText(r.name);
        await expect(rows.nth(i)).toContainText(r.amount);
      }
      await expect(rows.filter({ hasText: "BBQ sauce" })).toContainText("250 g · good until tomorrow · use soon");
    });
  } finally {
    await set(0, "");
    await saved.putBack();
  }
});
