import { expect, test } from "@playwright/test";
import { FAKE_LUNCHFLOW } from "./env";

// The suggested emergency fund counts groceries with no budget at their typical month,
// and says what the figure is three months of. Like the other Money tests it connects
// the made-up bank, and erases it again so the Money screenshots stay as approved.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

/**
 * Made-up shops sorted as Groceries by the default rule, in 4 of the 6 full months before
 * the suite's Monday, 16 November 2026, on uneven days so no bill is found. The median of
 * £300, £320, £280 and £310 is £305; three months is £915, up to the next £100: £1,000.
 */
const PAYMENTS = [
  { id: "e1", date: "2026-07-03", pence: -30000, text: "TESCO EXAMPLE" },
  { id: "e2", date: "2026-08-28", pence: -32000, text: "TESCO EXAMPLE" },
  { id: "e3", date: "2026-09-10", pence: -28000, text: "TESCO EXAMPLE" },
  { id: "e4", date: "2026-10-25", pence: -31000, text: "TESCO EXAMPLE" },
];

test("the suggested emergency fund counts groceries at their typical month, and says so", async ({ page, request }) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await request.post(`${FAKE_LUNCHFLOW}/__balance?pence=184250`);
  await request.post(`${FAKE_LUNCHFLOW}/__transactions`, { data: PAYMENTS });
  await page.goto("/life/money");
  // From a known start: a run that stopped half-way may have left the bank connected.
  const erase = page.getByRole("button", { name: "Erase all bank data" });
  if ((await erase.count()) > 0) await erase.click();
  await page.getByRole("button", { name: "Connect Lunch Flow" }).click();
  await page.getByRole("button", { name: "Connect this account" }).click();

  try {
    const goals = page.getByRole("region", { name: "Goals" });
    const fund = goals.getByRole("listitem").filter({ hasText: "Emergency fund" });
    await expect(fund).toContainText("Emergency fund: £1,000.00, in a saver");
    await expect(fund).toContainText(
      "Three months of £305.00 a month: bills, plus groceries and essentials at their typical month.",
    );
    await page.reload();
    await expect(fund).toContainText("Three months of £305.00 a month");

    // It holds on the smallest phone, with no sideways scroll.
    await page.setViewportSize({ width: 360, height: 780 });
    await expect(fund).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
  } finally {
    // Back as it was.
    await request.post(`${FAKE_LUNCHFLOW}/__transactions`, { data: [] });
    await page.goto("/life/money");
    await page.getByRole("button", { name: "Erase all bank data" }).click();
    await expect(page.getByRole("button", { name: "Connect Lunch Flow" })).toBeVisible();
  }
});
