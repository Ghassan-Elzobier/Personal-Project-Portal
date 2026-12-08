import { expect, test } from "@playwright/test";

// The owner lets R&D see Compass's counts from /compass: Make a key shows the key
// once to copy, the row says it is on at once and after a reload (when the key is
// no longer shown), and Stop puts it back as the seed leaves it.

test("Make a key lets R&D see Compass's counts, shows the key once, and Stop turns it off", async ({ page }) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/compass");
  const row = page.getByRole("region", { name: "Let R&D see Compass's counts" });
  await expect(row.getByText("Never what they said.")).toBeVisible();

  await row.getByRole("button", { name: "Make a key" }).click();
  const key = row.getByLabel("R&D's key");
  await expect(key).toHaveText(/^cmk1\.[\w-]{40,}$/);
  await expect(row.getByText("COMPASS_METRICS_KEY")).toBeVisible();
  await expect(row.getByRole("button", { name: "Make a new key" })).toBeVisible();

  await page.reload();
  await expect(row.getByText("On. R&D reads the counts on its next Compass run.")).toBeVisible();
  await expect(key).toHaveCount(0);

  await row.getByRole("button", { name: "Stop" }).click();
  await expect(row.getByRole("button", { name: "Make a key" })).toBeVisible();
  await page.reload();
  await expect(row.getByRole("button", { name: "Make a key" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Stop" })).toHaveCount(0);
});
