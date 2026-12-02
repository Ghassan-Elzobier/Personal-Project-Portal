import { expect, test } from "@playwright/test";

// The Learn pages show what Claude taught through the connector: the seeded
// lesson has a plan, three answers (one a confident miss) and no claims.
test("a lesson opens from the list and shows its plan and answers", async ({ page }) => {
  await page.goto("/study/learn");
  await page.getByRole("link", { name: /why tiling cuts memory traffic/i }).click();

  await expect(page.getByRole("heading", { level: 1, name: /why tiling cuts memory traffic/i })).toBeVisible();
  await expect(page.getByText("1 of 2 right, 1 sure but wrong").first()).toBeVisible();
  await expect(page.getByText("After: Memory is slow, Threads reuse a tile")).toBeVisible();
  await expect(page.getByText("Sure but wrong", { exact: true })).toBeVisible();
  await expect(page.getByText("Did not know")).toBeVisible();
  await expect(page.getByText("Nothing was saved from this lesson.")).toBeVisible();
});

test("a lesson that does not exist is a not-found page", async ({ page }) => {
  const response = await page.goto("/study/learn/999999");
  expect(response?.status()).toBe(404);
});

// After a finished lesson, the Learn page offers a mixed practice session.
test("the Learn page offers a practice prompt once a lesson is finished", async ({ page }) => {
  await page.goto("/study/learn");
  const prompt = page.getByRole("textbox", { name: "Practice prompt" });
  await expect(prompt).toHaveValue(/practice session with the portal tutor/);
  await expect(prompt).toHaveValue(/mixed across my lessons/);
  const copy = page.getByRole("region", { name: "Practise a mix" }).getByRole("button", { name: "Copy prompt" });
  expect((await copy.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(wide).toBe(false);
});
