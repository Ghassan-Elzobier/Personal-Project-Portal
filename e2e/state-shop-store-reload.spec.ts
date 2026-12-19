import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { connectClaude } from "./connector";

// A tick in store waits on the phone until it sends. Reloaded before it has, the
// shopping card still opens in store with the tick on, not back on the links; once
// it sends, the tick is saved. Unticking puts the week back as it was.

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

test("a tick in store not sent yet still opens in store after a reload", async ({ page, request }) => {
  await aWeekToDeliver(page, request);
  await page.getByRole("button", { name: "Shop in store" }).click();
  const notFound = (await page
    .getByRole("button", { name: / not found$/ })
    .first()
    .getAttribute("aria-label"))!;
  const name = notFound.replace(/ not found$/, "");
  const tick = page.getByRole("button", { name: new RegExp(`^${escape(name)} ×`) }).first();

  // No signal for saves: the tick waits on the phone.
  const hold = (route: Route) => (route.request().method() === "POST" ? route.abort() : route.fallback());
  await page.route("**/life/kitchen**", hold);
  try {
    await tick.click();
    await expect(tick).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(page.getByRole("button", { name: "Done shopping" })).toBeVisible();
    await expect(tick).toHaveAttribute("aria-pressed", "true");
  } finally {
    await page.unroute("**/life/kitchen**", hold);
  }

  try {
    // With signal back it sends, and a reload shows it saved.
    await expect(page.getByText("Saved on this phone. It sends when there's signal.")).toHaveCount(0, {
      timeout: 30_000,
    });
    await page.reload();
    await expect(tick).toHaveAttribute("aria-pressed", "true");
  } finally {
    await page.goto("/life/kitchen?tab=shop");
    if ((await tick.count()) && (await tick.getAttribute("aria-pressed")) === "true") await tick.click();
    await expect(tick).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByText("Saved on this phone. It sends when there's signal.")).toHaveCount(0, {
      timeout: 30_000,
    });
    await page.reload();
    await expect(page.getByRole("button", { name: "Delivery arrived" })).toBeVisible();
  }
});

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
