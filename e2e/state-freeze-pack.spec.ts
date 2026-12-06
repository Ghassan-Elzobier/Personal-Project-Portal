import { expect, test } from "@playwright/test";
import { ownerDatabase } from "./owner-database";

// A spare part-pack goes in the freezer on its last good day. Today and the Cupboard
// say "Freeze the 3 plain naans today"; ticking it moves the naans into a frozen pack,
// at once and after a reload, and the Cupboard's Undo puts them back. The pack is set
// up through the database (a shop is what dates it) and cleared after. No recipe uses
// naans, so no plan or list does either.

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
/** Three naans left of a pack whose last good day is today. */
const lastDay = async () => {
  await clear();
  await stock([{ item: ITEM, qty: 3, good_until: TODAY }], "add");
};

test("ticking Freeze on Today moves the pack into the freezer, and it stays there after a reload", async ({ page }) => {
  await lastDay();
  try {
    await page.goto("/");
    const day = page.getByRole("region", { name: "Your day" });
    const row = day.getByRole("listitem").filter({ hasText: "Freeze the 3 plain naans today." });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Done: Freeze" }).click();
    await expect(page.getByText("In the freezer.", { exact: false })).toBeVisible();
    await page.reload();
    await expect(day.getByText("Freeze the 3 plain naans today.")).toHaveCount(0);

    await page.goto("/life/kitchen?tab=cupboard");
    const item = page.getByRole("listitem").filter({ hasText: "Plain naans" });
    await expect(item).toContainText("3 · 3 frozen");
    await expect(item.getByRole("button", { name: "Freeze the plain naans" })).toHaveCount(0);
  } finally {
    await clear();
  }
});

test("Freeze it in the Cupboard freezes the pack, and Undo puts it back in the fridge", async ({ page }) => {
  await lastDay();
  try {
    await page.goto("/life/kitchen?tab=cupboard");
    const item = page.getByRole("listitem").filter({ hasText: "Plain naans" });
    const freeze = item.getByRole("button", { name: "Freeze the plain naans" });
    await expect(item).toContainText("Freeze the 3 plain naans today.");
    await freeze.click();
    await expect(item).toContainText("3 · 3 frozen");
    await expect(freeze).toHaveCount(0);
    // Undo puts the naans back on today's pack.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(item).toContainText("Freeze the 3 plain naans today.");
    await page.reload();
    await expect(item).toContainText("Freeze the 3 plain naans today.");
    await expect(item).not.toContainText("frozen");
    // Frozen again, it stays frozen after a reload.
    await freeze.click();
    await expect(item).toContainText("3 · 3 frozen");
    await page.reload();
    await expect(item).toContainText("3 · 3 frozen");
  } finally {
    await clear();
  }
});
