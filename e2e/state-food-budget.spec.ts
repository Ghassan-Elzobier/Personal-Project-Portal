import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { connectClaude } from "./connector";
import { ownerDatabase } from "./owner-database";

// One food budget: with Life's weekly budget blank, the shop follows Money's groceries
// budget a week, on the Kitchen, on Meals and as a hint in Life settings. The groceries
// budget is set and cleared through the database's own function (Money's page sets it
// too, but needs the made-up bank connected), so the other screenshots stay as approved.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

/** The suite's pinned day, a Monday. */
const TODAY = "2026-11-16";

/** A week to shop for. An earlier save test may have planned one; alone on a fresh database, none has. */
async function aPlannedWeek(page: Page, request: APIRequestContext) {
  const claude = await connectClaude(page, request);
  try {
    const day = JSON.parse((await claude.call("get_life_day", { date: TODAY })).text) as {
      routine: { kind: string; slot?: string; detail: string }[];
    };
    const breakfast = day.routine.find((r) => r.kind === "meal" && r.slot === "breakfast");
    if (breakfast && breakfast.detail !== "Nothing planned") return;
    const planned = await claude.call("plan_meal_week", {});
    expect(planned.isError, planned.text).toBe(false);
  } finally {
    await claude.disconnect();
  }
}

test("with Life's budget blank, the shop uses Money's groceries a week, and none with neither set", async ({
  page,
  request,
}) => {
  await aPlannedWeek(page, request);
  const db = await ownerDatabase();
  // From a known start: Life's own weekly budget is blank.
  await page.goto("/life/settings");
  await expect(page.getByLabel("Weekly budget £")).toHaveValue("");
  await expect(page.getByText(/Money's groceries/)).toHaveCount(0);

  // £260 a month of groceries is £60 a week.
  await db.call("money_set_category_budget", { p_key: "groceries", p_pence: 26_000 });
  try {
    await page.goto("/life/kitchen?tab=shop");
    await expect(page.getByText(/of (your )?£60\.00/).first()).toBeVisible();
    await page.goto("/life");
    await expect(page.getByText(/of £60\.00/).first()).toBeVisible();

    await page.goto("/life/settings");
    await expect(page.getByText("Blank uses Money's groceries: £60.00 a week.")).toBeVisible();
    // Typing a number of your own overrides it, and the hint says what Money plans.
    await page.getByLabel("Weekly budget £").fill("75");
    await expect(page.getByText("Money plans £60.00 a week for groceries.")).toBeVisible();
    await page.getByLabel("Weekly budget £").fill("");

    // The hint holds at 360 px: nothing runs off the side.
    await page.setViewportSize({ width: 360, height: 800 });
    await page.reload();
    await expect(page.getByText("Blank uses Money's groceries: £60.00 a week.")).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide).toBeLessThanOrEqual(360);
  } finally {
    await db.call("money_set_category_budget", { p_key: "groceries", p_pence: null });
  }

  // Neither set: no budget on the shop.
  await page.goto("/life/kitchen?tab=shop");
  await expect(page.getByText(/of (your )?£60\.00/)).toHaveCount(0);
});
