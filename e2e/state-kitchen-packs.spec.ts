import { expect, test } from "@playwright/test";
import { connectClaude } from "./connector";
import { ownerDatabase } from "./owner-database";

// Every pack keeps its own date, as the owner sees it: what is left of an old pack
// and a new one show as their total with the soonest date and the next, not as one
// amount with the new pack's date; Claude's get_kitchen says the same; and typing
// how much is left in the Cupboard keeps both dates, at once and after a reload.
// The packs are set up through the database (a delivery is what dates them) and put
// back after. BBQ sauce is in no recipe, so no plan or list uses it.

test.setTimeout(120_000);

const ITEM = "bbq-sauce";

test("two packs show their total, the soonest date and the next, and how much is left keeps both", async ({
  page,
  request,
}) => {
  const db = await ownerDatabase();
  const stock = (changes: object[], mode: "add" | "set") => db.call("life_stock", { p_changes: changes, p_mode: mode });
  await stock([{ item: ITEM, qty: 0, good_until: "" }], "set");
  // 200 g left, good until tomorrow, and a fresh 500 g pack, good until Friday.
  await stock(
    [
      { item: ITEM, qty: 200, good_until: "2026-11-17" },
      { item: ITEM, qty: 500, good_until: "2026-11-20" },
    ],
    "add",
  );
  try {
    await page.goto("/life/kitchen?tab=cupboard");
    const row = page.getByRole("listitem").filter({ hasText: "BBQ sauce" });
    await expect(row).toContainText("700 g · good until tomorrow, then friday 20 nov · use soon");

    const claude = await connectClaude(page, request);
    try {
      const answer = await claude.call("get_kitchen", {});
      expect(answer.isError, answer.text).toBe(false);
      const read = JSON.parse(answer.text) as { cupboard: { in_stock: { name: string }[] } };
      expect(read.cupboard.in_stock.find((r) => r.name === "BBQ sauce")).toMatchObject({
        amount: "700 g",
        good_until: "2026-11-17",
        then_until: "2026-11-20",
        use_soon: true,
      });
    } finally {
      await claude.disconnect();
    }

    // 600 g left: the 100 g gone comes off the pack that goes off first.
    await page.goto("/life/kitchen?tab=cupboard");
    await row.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel(/How much is left/).fill("600");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("600 g · good until tomorrow, then friday 20 nov");
    await page.reload();
    await expect(row).toContainText("600 g · good until tomorrow, then friday 20 nov");
  } finally {
    await stock([{ item: ITEM, qty: 0, good_until: "" }], "set");
  }
});
