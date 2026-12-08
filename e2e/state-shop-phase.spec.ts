import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { connectClaude } from "./connector";

// A batch week shopped in store: an item ticked into the basket, then Done shopping.
// The card says the shop was delivered, at once and after a reload, and no longer
// opens in shopping mode with a tick list. Undo delivery and unticking the item put
// the week back as it was.

test.describe.configure({ mode: "serial" });
test.setTimeout(150_000);

/** A batch week waiting for its delivery, planned as one if the week isn't. */
async function aWeekToDeliver(page: Page, request: APIRequestContext) {
  await page.goto("/life/kitchen?tab=shop");
  if (await page.getByRole("button", { name: "Delivery arrived" }).count()) return;
  const claude = await connectClaude(page, request);
  try {
    const planned = await claude.call("plan_meal_week", { mode: "batch" });
    expect(planned.isError, planned.text).toBe(false);
  } finally {
    await claude.disconnect();
  }
  await page.goto("/life/kitchen?tab=shop");
  await expect(page.getByRole("button", { name: "Delivery arrived" })).toBeVisible();
}

test("a shop done in store shows as delivered after a reload, not in shopping mode", async ({ page, request }) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await aWeekToDeliver(page, request);

  // In store: tick the first item into the basket, and see it saved.
  await page.getByRole("button", { name: "Shop in store" }).click();
  await expect(page.getByText(/^Tick each item as it goes in the basket/)).toBeVisible();
  const notFound = (await page
    .getByRole("button", { name: / not found$/ })
    .first()
    .getAttribute("aria-label"))!;
  const name = notFound.replace(/ not found$/, "");
  // The item's tick: its name and pack count (the ✓ itself is hidden from the name).
  const tick = page.getByRole("button", { name: new RegExp(`^${escape(name)} ×`) }).first();
  await tick.click();
  await expect(tick).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(tick).toHaveAttribute("aria-pressed", "true");

  try {
    // Done shopping, and put it away.
    await page.getByRole("button", { name: "Done shopping" }).click();
    await page.getByRole("button", { name: /^Put \d+ items? away$/ }).click();

    const delivered = page.getByText(/^Delivered .+\. It's all in the cupboard tab\.$/);
    for (const when of ["at once", "after a reload"]) {
      if (when === "after a reload") await page.reload();
      await expect(delivered, when).toBeVisible();
      await expect(page.getByText(/Tick each item/), when).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Basket" }), when).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Done shopping" }), when).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Shop in store" }), when).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Undo delivery" }), when).toBeVisible();
    }
  } finally {
    // Put the week back: undo the delivery, untick the item, and it opens on the links again.
    await page.goto("/life/kitchen?tab=shop");
    const undo = page.getByRole("button", { name: "Undo delivery" });
    if (await undo.count()) {
      await undo.click();
      await expect(page.getByRole("button", { name: "Done shopping" })).toBeVisible();
    }
    if ((await tick.count()) && (await tick.getAttribute("aria-pressed")) === "true") await tick.click();
    await expect(tick).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByText("Saved on this phone. It sends when there's signal.")).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "Delivery arrived" })).toBeVisible();
  }
});

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
