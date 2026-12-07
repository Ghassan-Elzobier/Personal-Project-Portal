import { expect, test } from "@playwright/test";

// A wanted role whose advert names a closing day shows it, and while it is within the
// week and not applied for it sits under "Closing soon" on Applications and on the
// Today card (#127). Applying takes it off at once and after a reload. The role is made
// up and added by hand with its closing day; it can't be deleted, so the test ends by
// passing on it. The suite's clock is pinned to Monday 16 November 2026.

test.describe.configure({ mode: "serial" });
test.setTimeout(60_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

test("a saved role closing within the week is listed as closing soon until it is applied for", async ({ page }) => {
  const title = unique("Rendering engineer");
  await page.goto("/jobs?view=sources");
  const byHand = page.getByRole("region", { name: "Add a role by hand" });
  await byHand.getByLabel("Role title").fill(title);
  await byHand.getByLabel("Employer").fill("Example Ltd");
  await byHand.getByLabel("Closes").fill("2026-11-19");
  await byHand.getByRole("button", { name: "Add role" }).click();
  const pane = page.getByLabel(`Role: ${title}`);
  await expect(pane).toBeVisible();
  await expect(pane.getByText("Closes 19 Nov")).toBeVisible();

  // Applications lists it as closing soon, at once and after a reload.
  await page.goto("/jobs?view=applications");
  const closing = page.getByRole("region", { name: "Closing soon" });
  const row = closing.getByRole("listitem").filter({ hasText: title });
  await expect(row).toContainText("Closes 19 Nov");
  await page.reload();
  await expect(row).toContainText("Closes 19 Nov");

  // Today's job-hunt card names the day.
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Closes Thu" }).first()).toBeVisible();

  // Applied for: it leaves the list, at once and after a reload.
  await page.goto("/jobs?view=applications");
  await row.getByRole("link").click();
  await expect(pane).toBeVisible();
  await pane.getByLabel("Stage").selectOption("applied");
  await expect(closing.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: title }).filter({ hasText: "Closes 19 Nov" })).toHaveCount(
    0,
  );

  // Back out of everything in progress: pass on the role.
  await pane.getByLabel("Stage").selectOption("passed");
  await expect(pane.getByLabel("Stage")).toHaveValue("passed");
});
