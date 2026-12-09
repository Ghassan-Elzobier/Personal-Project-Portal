import { expect, test, type Page } from "@playwright/test";
import { FIXED_NOW } from "./env";

// Compass's page holds phone alerts, the counts key and what Compass remembers, so it
// sits under More in both spaces, whether or not there are cards, and opening it
// from Life keeps you in Life.

async function openMore(page: Page, path: string) {
  await page.clock.setFixedTime(new Date(FIXED_NOW));
  await page.goto(path);
  const bar = page.locator("nav[aria-label='Main']").last();
  await bar.locator("summary", { hasText: "More" }).click();
  return bar.locator("details");
}

test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "pixel-7", "The phone's tab bar, at the owner's size");
});

test("Work's More menu on Today has Compass under Plan, and it opens", async ({ page }) => {
  // Study belongs to Work, so Today after it opens in the Work space.
  await page.goto("/study");
  const menu = await openMore(page, "/");
  const compass = menu.getByRole("group", { name: "Plan" }).getByRole("link", { name: "Compass", exact: true });
  await expect(compass).toBeVisible();
  await expect(compass).toHaveAttribute("href", "/compass");
  expect((await page.request.get("/compass")).status()).toBeLessThan(400);
});

test("Life's More menu has Compass, and it opens in Life", async ({ page }) => {
  const menu = await openMore(page, "/life");
  const compass = menu.getByRole("link", { name: "Compass", exact: true });
  await expect(compass).toHaveAttribute("href", "/compass");
  expect((await page.request.get("/compass")).status()).toBeLessThan(400);
  await compass.click();
  await expect(page).toHaveURL(/\/compass$/);
  await expect(page.getByRole("heading", { level: 1, name: "Compass" })).toBeVisible();
  const spaceNav = page.getByRole("navigation", { name: "Space" });
  await expect(spaceNav.getByRole("link", { name: "Life", exact: true })).toHaveAttribute("aria-current", "true");
  await expect(spaceNav.getByRole("link", { name: "Work", exact: true })).not.toHaveAttribute("aria-current", /.+/);
});
