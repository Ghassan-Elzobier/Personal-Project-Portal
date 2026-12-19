import { expect, test } from "@playwright/test";
import { ownerDatabase } from "./owner-database";

// Fresh food's Edit sheet in the Cupboard says where it is: food past its date that
// was frozen in time goes in the freezer and counts again, at once and after a
// reload; taken out, it is good for the FSA's 24 hours; and food still fresh past
// its date gets a later day. The pack is set up through the database (a shop is what
// dates it) and cleared after. No recipe uses naans, so no plan or list does either.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const ITEM = "naan";
/** The suite's pinned day, a Monday. */
const TODAY = "2026-11-16";

async function stock(changes: object[], mode: "add" | "set") {
  const db = await ownerDatabase();
  await db.call("life_stock", { p_changes: changes, p_mode: mode });
}
const clear = () => stock([{ item: ITEM, qty: 0, good_until: "" }], "set");

test("food past its date marked frozen counts again, and back in the fridge it is good until tomorrow", async ({
  page,
}) => {
  await clear();
  // Three naans whose date was Saturday.
  await stock([{ item: ITEM, qty: 3, good_until: "2026-11-14" }], "add");
  try {
    await page.goto("/life/kitchen?tab=cupboard");
    const row = page.getByRole("listitem").filter({ hasText: "Plain naans" });
    await expect(row).toContainText("past its date");

    await row.getByRole("button", { name: "Edit" }).click();
    const sheet = page.getByRole("dialog", { name: "Plain naans" });
    await sheet.getByRole("button", { name: "Freezer" }).click();
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("3 · 3 frozen");
    await expect(row).not.toContainText("past its date");
    await page.reload();
    await expect(row).toContainText("3 · 3 frozen");

    // Out of the freezer: the sheet starts frozen and offers tomorrow.
    await row.getByRole("button", { name: "Edit" }).click();
    await expect(sheet.getByRole("button", { name: "Freezer" })).toHaveAttribute("aria-pressed", "true");
    await sheet.getByRole("button", { name: "Fridge" }).click();
    await expect(sheet.getByLabel("Still fresh until")).toHaveValue("2026-11-17");
    await expect(sheet).toContainText("within 24 hours");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("3 · good until tomorrow");
    await expect(row).not.toContainText("frozen");
    await page.reload();
    await expect(row).toContainText("3 · good until tomorrow");
  } finally {
    await clear();
  }
});

test("food still fresh past its date gets a later day, at once and after a reload", async ({ page }) => {
  await clear();
  await stock([{ item: ITEM, qty: 2, good_until: TODAY }], "add");
  try {
    await page.goto("/life/kitchen?tab=cupboard");
    const row = page.getByRole("listitem").filter({ hasText: "Plain naans" });
    await expect(row).toContainText("2 · good until today");

    await row.getByRole("button", { name: "Edit" }).click();
    const sheet = page.getByRole("dialog", { name: "Plain naans" });
    await expect(sheet.getByRole("button", { name: "Fridge" })).toHaveAttribute("aria-pressed", "true");
    await sheet.getByLabel("Still fresh until").fill("2026-11-18");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("2 · good until wednesday 18 nov");
    await page.reload();
    await expect(row).toContainText("2 · good until wednesday 18 nov");
  } finally {
    await clear();
  }
});
