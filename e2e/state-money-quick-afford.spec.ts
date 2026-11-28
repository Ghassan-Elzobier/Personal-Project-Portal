import { expect, test } from "@playwright/test";
import { FAKE_LUNCHFLOW } from "./env";

// "Can I afford it?" from the top of Money: the This week card asks with one cost and
// one tap, gives the same answer as the planned-purchase form, saves nothing, and holds
// at both phone widths. Like the other Money tests it connects the made-up bank, and
// erases it again so the Money screenshots stay as approved.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

test("This week answers whether a cost fits, the same as Planned purchases, saving nothing", async ({
  page,
  request,
}) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await request.post(`${FAKE_LUNCHFLOW}/__balance?pence=123456`);
  await request.post(`${FAKE_LUNCHFLOW}/__transactions`, { data: [] });
  await page.goto("/life/money");
  // From a known start: a run that stopped half-way may have left the bank connected.
  const erase = page.getByRole("button", { name: "Erase all bank data" });
  if ((await erase.count()) > 0) await erase.click();
  await page.getByRole("button", { name: "Connect Lunch Flow" }).click();
  await page.getByRole("button", { name: "Connect this account" }).click();

  const week = page.getByRole("region", { name: "This week" });
  const plan = page.getByRole("region", { name: "Your plan" });
  const planned = page.getByRole("region", { name: "Planned purchases" });
  const cost = week.getByLabel("Cost (£)");
  const ask = week.getByRole("button", { name: "Can I afford it?" });
  const fits = "It fits without changing your weekly amount.";
  try {
    // No weekly amount yet: nothing to weigh a cost against, so no check.
    await expect(week.getByText("Set the amount you live on each week")).toBeVisible();
    await expect(cost).toHaveCount(0);

    // The suite's clock is Monday 16 November: £150 a week to live on, nothing spent yet.
    await plan.getByLabel("To live on each week (£)").fill("150");
    await plan.getByRole("button", { name: "Save the plan" }).click();
    await expect(week.getByText("£150.00 left")).toBeVisible();
    await expect(planned.getByText("Nothing planned.")).toBeVisible();

    // One cost and one tap, with the planned form still shut.
    await expect(ask, "nothing to ask about until there is a cost").toBeDisabled();
    await cost.fill("60");
    await ask.click();
    await expect(week.getByText(fits)).toBeVisible();
    await expect(week.getByText("About 3 days of your weekly amount.")).toBeVisible();
    await expect(week.getByRole("link", { name: "Plan it" })).toHaveAttribute("href", "#planned-title");
    await expect(planned.getByRole("button", { name: "Plan a purchase" })).toBeVisible();

    // The planned form gives the same verdict for the same cost.
    await planned.getByRole("button", { name: "Plan a purchase" }).click();
    await planned.getByLabel("Cost (£)").fill("60");
    await planned.getByRole("button", { name: "Can I afford it?" }).click();
    await expect(planned.getByText(fits)).toBeVisible();
    await planned.getByRole("button", { name: "Cancel", exact: true }).click();

    // The answer belongs to the cost it was asked for.
    await cost.fill("61");
    await expect(week.getByText(fits)).toHaveCount(0);

    // More than is safe: it says so, in place.
    await cost.fill("5000");
    await ask.click();
    await expect(
      week.getByText(/^It would take you £3765\.44 past what's safe to spend before payday on 2026-11-30\./),
    ).toBeVisible();

    // Asking saved nothing, now or after a reload.
    await expect(week.getByText("£150.00 left")).toBeVisible();
    await expect(planned.getByText("Nothing planned.")).toBeVisible();
    await page.reload();
    await expect(week.getByText("£150.00 left")).toBeVisible();
    await expect(planned.getByText("Nothing planned.")).toBeVisible();

    // At both phone widths the card holds and the field and button are thumb-sized.
    for (const width of [360, 412]) {
      await page.setViewportSize({ width, height: 915 });
      await expect(ask).toBeVisible();
      const overflow = await week.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow, `This week at ${width} px`).toBeLessThanOrEqual(0);
      const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(pageOverflow, `Money at ${width} px`).toBeLessThanOrEqual(0);
      for (const target of [cost, ask]) {
        const box = await target.boundingBox();
        expect(box?.height ?? 0, `${width} px`).toBeGreaterThanOrEqual(44);
      }
    }
  } finally {
    // Back as it was.
    await page.goto("/life/money");
    await plan.getByLabel("To live on each week (£)").fill("");
    await plan.getByRole("button", { name: "Save the plan" }).click();
    await expect(week.getByText("Set the amount you live on each week")).toBeVisible();
    await page.getByRole("button", { name: "Erase all bank data" }).click();
    await expect(page.getByRole("button", { name: "Connect Lunch Flow" })).toBeVisible();
  }
});
