import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { connectClaude } from "./connector";

// Product sizes: an ingredient can have more than one Sainsbury's product saved, one
// per size, and the list buys the size or mix that costs least. Saving a second size
// keeps the first, both are there after a reload, and forgetting one keeps the other.
// The test forgets both, so the list is as it found it.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

/** The suite's pinned day, a Monday. */
const TODAY = "2026-11-16";
const BIG = "https://www.sainsburys.co.uk/gol-ui/product/example-sizes-big-900g";
const SMALL = "https://www.sainsburys.co.uk/gol-ui/product/example-sizes-small-600g";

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

const sheet = (page: Page) => page.getByRole("dialog", { name: /^Sainsbury's product for / });
const sizes = (page: Page) => sheet(page).getByRole("group", { name: "Sizes saved" });

async function fillProduct(page: Page, url: string, name: string, qty: string, price: string) {
  await sheet(page).getByLabel("Product link").fill(url);
  await sheet(page).getByLabel("Name", { exact: true }).fill(name);
  await sheet(page).getByLabel("Pack", { exact: true }).fill(qty);
  await sheet(page).getByLabel("Price £").fill(price);
  await sheet(page).getByRole("button", { name: "Save product" }).click();
  await expect(sheet(page)).toBeHidden();
}

test("a second size is saved beside the first, kept after a reload, and each is forgotten on its own", async ({
  page,
  request,
}) => {
  await aPlannedWeek(page, request);
  await page.goto("/life/kitchen?tab=shop");
  // A line counted in grams with no product picked yet.
  const line = page
    .getByRole("listitem")
    .filter({ hasText: /\d (g|kg) needed/ })
    .filter({ has: page.getByRole("button", { name: "Pick", exact: true }) })
    .first();
  await line.getByRole("button", { name: "Pick", exact: true }).click();
  await fillProduct(page, BIG, "Example big size", "900", "4.20");
  const mine = page.getByRole("listitem").filter({ hasText: /Example (big|small) size/ });
  await expect(mine).toHaveCount(1);

  // Another size, beside the first.
  await mine.getByRole("button", { name: "Product", exact: true }).click();
  await expect(sizes(page).getByRole("button", { name: "900 g" })).toHaveAttribute("aria-pressed", "true");
  await sizes(page).getByRole("button", { name: "Another size" }).click();
  await expect(sheet(page).getByLabel("Product link")).toHaveValue("");
  await fillProduct(page, SMALL, "Example small size", "600", "3.00");

  await page.reload();
  await expect(mine).toHaveCount(1);
  await mine.getByRole("button", { name: "Product", exact: true }).click();
  await expect(sizes(page).getByRole("button", { name: "900 g" })).toBeVisible();
  await expect(sizes(page).getByRole("button", { name: "600 g" })).toBeVisible();

  // Forgetting one keeps the other.
  await sizes(page).getByRole("button", { name: "600 g" }).click();
  await expect(sheet(page).getByLabel("Product link")).toHaveValue(SMALL);
  await sheet(page).getByRole("button", { name: "Forget it" }).click();
  await expect(sheet(page)).toBeHidden();
  await page.reload();
  await mine.getByRole("button", { name: "Product", exact: true }).click();
  await expect(sizes(page).getByRole("button", { name: "600 g" })).toHaveCount(0);
  await expect(sizes(page).getByRole("button", { name: "900 g" })).toBeVisible();

  // Back as it was.
  await sizes(page).getByRole("button", { name: "900 g" }).click();
  await sheet(page).getByRole("button", { name: "Forget it" }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByRole("listitem").filter({ hasText: /Example (big|small) size/ })).toHaveCount(0);
});
