import { expect, test, type Locator } from "@playwright/test";

// Life Settings holds the food rules, cook days, shops and gym days. Its controls are
// 44 px thumb targets like the rest of the portal (#275): the + Add buttons and
// Remove were once bare 20 px text beside the time boxes, Fine / Flag / Avoid were
// 36 px, and the day and kit pills a 40 px copy of the shared ToggleChip.
// Runs at the Pixel 7's 412 px and the 360 px small phone (playwright.config.ts).
// Nothing here is saved: it only taps controls that change the unsaved form.

const MIN = 43.5;

async function tooSmall(targets: Locator): Promise<string[]> {
  const small: string[] = [];
  for (const target of await targets.all()) {
    if (!(await target.isVisible())) continue;
    const box = await target.boundingBox();
    if (!box || box.height < MIN)
      small.push(`"${(await target.textContent())?.trim()}" is ${Math.round(box?.height ?? 0)} px tall`);
  }
  return small;
}

test("every button on Life Settings is a thumb-sized target", async ({ page }) => {
  await page.goto("/life/settings");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Save settings" }) });
  await expect(form).toBeVisible();

  const allergens = form.locator("summary", { hasText: "Other allergens" });
  await allergens.click();
  await expect(form.getByRole("group", { name: "Milk rule" })).toBeVisible();

  // "+ Add a short cook" shows only below four short cooks; removing one (unsaved) shows it.
  const fresh = form.locator("section#fresh");
  if (!(await fresh.getByRole("button", { name: "+ Add a short cook" }).isVisible()))
    await fresh.getByRole("listitem").first().getByRole("button", { name: "Remove" }).click();

  for (const name of ["+ Add a cook session", "+ Add a short cook", "+ Add a shop"])
    await expect(form.getByRole("button", { name, exact: true })).toBeVisible();
  expect(await form.getByRole("button", { name: "Remove", exact: true }).count()).toBeGreaterThan(0);
  expect(await form.getByRole("group", { name: "Egg rule" }).getByRole("button").count()).toBe(3);

  // Save settings is the shared btn-life style used on every page, outside this change.
  const controls = form.getByRole("button").filter({ hasNotText: "Save settings" });
  const small = [...(await tooSmall(controls)), ...(await tooSmall(allergens))];
  expect(small, `targets under ${MIN} px`).toEqual([]);

  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(sideways, "the page does not scroll sideways").toBe(false);
});

test("the day and kit choices are shared toggle chips that mark themselves pressed", async ({ page }) => {
  await page.goto("/life/settings");
  const gym = page.locator("section#gym");
  const mon = gym.getByRole("button", { name: "Mon", exact: true });
  const before = await mon.getAttribute("aria-pressed");
  expect(before === "true" || before === "false").toBe(true);
  await mon.click();
  await expect(mon).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");

  const oven = page.getByRole("button", { name: "oven", exact: true });
  await expect(oven).toHaveAttribute("aria-pressed", /^(true|false)$/);
});
