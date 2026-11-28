import { expect, test } from "@playwright/test";
import { FAKE_LUNCHFLOW } from "./env";
import { ownerDatabase } from "./owner-database";

// A regular cost with no start day that Money saw start in the payments: its card says
// "Started on 3 Nov · seen in your payments" with a Not started yet button, and one tap
// takes the start away, at once and after a reload. The engine's write is the starting
// state no page builds (it comes from a sync), so it goes through the database as the
// engine sends it. The suite's clock is Monday 16 November 2026; the next payday is 30 Nov.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

test("a start seen in the payments says so, and Not started yet takes it away for good", async ({ page, request }) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await request.post(`${FAKE_LUNCHFLOW}/__transactions`, { data: [] });
  await request.post(`${FAKE_LUNCHFLOW}/__balance?pence=100000`);
  await page.goto("/life/money");
  // From a known start: a run that stopped half-way may have left the bank connected.
  const erase = page.getByRole("button", { name: "Erase all bank data" });
  if ((await erase.count()) > 0) await erase.click();
  await page.getByRole("button", { name: "Connect Lunch Flow" }).click();
  await page.getByRole("button", { name: "Connect this account" }).click();

  const pay = page.getByRole("region", { name: "Your pay" });
  const goals = page.getByRole("region", { name: "Goals" });
  const card = goals.getByRole("listitem").filter({ hasText: "Example lessons" });
  try {
    await pay.getByRole("combobox", { name: /^From the payday on/ }).selectOption("2026-11-30");
    await pay.getByLabel("Take-home a month (£)").fill("2000");
    await pay.getByRole("button", { name: "Save the pay" }).click();
    await expect(pay.getByText("£2,000.00 a month from 30 Nov")).toBeVisible();

    await goals.getByText("Add a goal").click();
    await goals.getByLabel("What it's for").fill("Example lessons");
    await goals.getByRole("combobox", { name: "Kind" }).selectOption("recurring");
    await goals.getByLabel("It costs (£)").fill("40");
    await goals.getByRole("combobox", { name: /^How often/ }).selectOption("monthly");
    await goals.getByRole("button", { name: "Add the goal" }).click();
    await expect(card.getByText("Fits from payday 30 Nov")).toBeVisible();

    // The engine saw it start on 3 November.
    const db = await ownerDatabase();
    const budget = await db.call<{ goals: { id: number; name: string }[] }>("money_budget", {
      p_month_start: "2026-11-01",
      p_week_start: "2026-11-16",
    });
    const id = budget.goals.find((g) => g.name === "Example lessons")!.id;
    await db.call("money_engine_apply", { p: { goal_starts: [{ goal: id, on: "2026-11-03" }] } });

    await page.reload();
    await expect(card.getByText("Started on 3 Nov")).toBeVisible();
    await expect(card.getByText("seen in your payments")).toBeVisible();
    const notStarted = card.getByRole("button", { name: "Not started yet" });

    await page.setViewportSize({ width: 360, height: 780 });
    await notStarted.scrollIntoViewIfNeeded();
    await expect(notStarted).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      "nothing pushes the page sideways",
    ).toBeLessThanOrEqual(360);

    await notStarted.click();
    await expect(card.getByText("Fits from payday 30 Nov")).toBeVisible();
    await expect(card.getByText("seen in your payments")).toHaveCount(0);
    await expect(notStarted).toHaveCount(0);
    await page.reload();
    await expect(card.getByText("Fits from payday 30 Nov")).toBeVisible();
    await expect(card.getByText("Started on 3 Nov")).toHaveCount(0);
    await expect(card.getByText("seen in your payments")).toHaveCount(0);
  } finally {
    // Back as it was: the cost and the pay removed, the bank data erased.
    await page.goto("/life/money");
    const remove = goals.getByRole("button", { name: "Remove Example lessons" });
    if ((await remove.count()) > 0) {
      await remove.click();
      await expect(remove).toHaveCount(0);
    }
    const removePay = pay.getByRole("button", { name: "Remove the pay from 30 Nov" });
    if ((await removePay.count()) > 0) {
      await removePay.click();
      await expect(removePay).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Erase all bank data" }).click();
    await expect(page.getByRole("button", { name: "Connect Lunch Flow" })).toBeVisible();
  }
});
