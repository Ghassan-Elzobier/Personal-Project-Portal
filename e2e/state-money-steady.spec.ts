import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_LUNCHFLOW } from "./env";

// A saver kept elsewhere can move a steady amount by standing order: the Goals card
// offers its pace rounded up to £5, one tap makes it the goal's monthly amount, still
// there after a reload, and "Back to the plan's pace" puts the offer back. Like the
// other Money tests it connects the made-up bank with a made-up pay and goal, and takes
// them away again so the Money screenshots stay as approved. The suite's clock is
// Monday 16 November 2026.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const GOAL = "Example steady saver";

const parts = (page: Page) => ({
  goals: page.getByRole("region", { name: "Goals" }),
  pay: page.getByRole("region", { name: "Your pay" }),
  plan: page.getByRole("region", { name: "Your plan" }),
});

async function putBack(page: Page, request: APIRequestContext) {
  const { goals, pay, plan } = parts(page);
  await page.goto("/life/money");
  // Every copy: a run that stopped half-way may have left one behind.
  const remove = goals.getByRole("button", { name: `Remove ${GOAL}` });
  for (let n = await remove.count(); n > 0; n--) {
    await remove.first().click();
    await expect(remove).toHaveCount(n - 1);
  }
  const removePay = pay.getByRole("button", { name: /^Remove the pay from / });
  if ((await removePay.count()) > 0) {
    await removePay.click();
    await expect(removePay).toHaveCount(0);
  }
  if ((await plan.count()) > 0) {
    await plan.getByLabel("To live on each week (£)").fill("");
    await plan.getByRole("button", { name: "Save the plan" }).click();
  }
  await request.post(`${FAKE_LUNCHFLOW}/__transactions`, { data: [] });
  const erase = page.getByRole("button", { name: "Erase all bank data" });
  if ((await erase.count()) > 0) await erase.click();
  await expect(page.getByRole("button", { name: "Connect Lunch Flow" })).toBeVisible();
}

test("a saver's steady standing order: one tap sets it, it stays after a reload, and one tap goes back to the plan's pace", async ({
  page,
  request,
}) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await page.setViewportSize({ width: 412, height: 915 });
  const { goals, pay, plan } = parts(page);
  await page.goto("/life/money");
  if ((await page.getByRole("button", { name: "Erase all bank data" }).count()) > 0) await putBack(page, request);

  await request.post(`${FAKE_LUNCHFLOW}/__transactions`, { data: [] });
  await request.post(`${FAKE_LUNCHFLOW}/__balance?pence=150000`);
  await page.getByRole("button", { name: "Connect Lunch Flow" }).click();
  await page.getByRole("button", { name: "Connect this account" }).click();
  try {
    await plan.getByLabel("To live on each week (£)").fill("150");
    await plan.getByRole("button", { name: "Save the plan" }).click();
    await pay.getByLabel("Salary a year (£)").fill("30000");
    await pay.getByRole("button", { name: "Save the pay" }).click();
    await expect(pay.getByText("£2,093.30 a month from 30 Nov")).toBeVisible();
    // A saving goal is kept in a saver unless you say otherwise.
    await goals.getByText("Add a goal").click();
    await goals.getByLabel("What it's for").fill(GOAL);
    await goals.getByLabel("Target (£)").fill("2500");
    await goals.getByRole("button", { name: "Add the goal" }).click();
    await expect(goals.getByText(GOAL, { exact: true })).toBeVisible();

    // £2,500 over a year is £208.34 a month: a £210 standing order keeps it on pace.
    const offer = goals.getByRole("button", { name: "Make it £210.00 a month" });
    const back = goals.getByRole("button", { name: "Back to the plan's pace" });
    await expect(goals.getByText("A standing order of £210.00 a month keeps it on pace.")).toBeVisible();
    await offer.click();
    await expect(goals.getByText("£210.00 a month, by standing order")).toBeVisible();
    await expect(offer).toHaveCount(0);
    await page.reload();
    await expect(goals.getByText("£210.00 a month, by standing order")).toBeVisible();
    await expect(goals.getByText("£210.00 on 30 Nov")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      "no sideways scroll at 412 px",
    ).toBeLessThanOrEqual(412);

    await back.click();
    await expect(offer).toBeVisible();
    await page.reload();
    await expect(offer).toBeVisible();
    await expect(goals.getByText("£210.00 a month, by standing order")).toHaveCount(0);
  } finally {
    await putBack(page, request);
  }
});
