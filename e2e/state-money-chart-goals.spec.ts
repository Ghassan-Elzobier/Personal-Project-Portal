import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_LUNCHFLOW } from "./env";

// A goal can be left out of Money's charts: untick it and the forecast and the pie of
// where the pay goes redraw without it, the card says what is left out, and the Goals
// card marks it; the tick is saved, so it is still off after a reload, and on the year
// view too. Putting every goal back restores the charts. Like the other Money tests it
// connects the made-up bank with a made-up pay and goal, and takes them away again so
// the Money screenshots stay as approved. The suite's clock is Monday 16 November 2026.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const GOAL = "Example trip";

const parts = (page: Page) => ({
  goals: page.getByRole("region", { name: "Goals" }),
  pay: page.getByRole("region", { name: "Your pay" }),
  plan: page.getByRole("region", { name: "Your plan" }),
  ahead: page.getByRole("region", { name: /^(The next 13 weeks|The year ahead)$/ }),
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

test("a goal left out of the charts redraws them without it, says so, and stays out after a reload until every goal is put back", async ({
  page,
  request,
}) => {
  page.on("dialog", (dialog) => void dialog.accept());
  const { goals, pay, plan, ahead } = parts(page);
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
    await goals.getByText("Add a goal").click();
    await goals.getByLabel("What it's for").fill(GOAL);
    await goals.getByLabel("Target (£)").fill("2400");
    await goals.getByRole("button", { name: "Add the goal" }).click();
    await expect(goals.getByText(GOAL, { exact: true })).toBeVisible();

    const chip = ahead.getByRole("group", { name: "Goals in the charts" }).getByRole("button", { name: GOAL });
    const legend = ahead.getByRole("list", { name: "What each slice is" });
    // The balance each Monday should start with: after the first payday, the goal's share counts.
    const checkpoints = ahead.locator("dl");
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    // £200 a month of about £2,093 is over 5%: the goal is a slice of its own.
    await expect(legend.getByText(GOAL, { exact: true })).toBeVisible();
    await expect(ahead.getByText(/^Of your pay, .* to goals/)).not.toContainText(" 0% to goals");
    const before = await checkpoints.textContent();

    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await expect(ahead.getByText(`Without: ${GOAL}.`)).toBeVisible();
    await expect(legend.getByText(GOAL, { exact: true })).toHaveCount(0);
    await expect(ahead.getByText(/ 0% to goals/)).toBeVisible();
    await expect(goals.getByText("Left out of the charts above")).toBeVisible();
    // Held in a saver, its share left the account each payday: without it, the checkpoints rise.
    await expect(checkpoints).not.toHaveText(before ?? "");

    await page.reload();
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await expect(ahead.getByText(`Without: ${GOAL}.`)).toBeVisible();
    await expect(goals.getByText("Left out of the charts above")).toBeVisible();

    // The year view leaves it out too, and has no Monday checkpoints.
    await ahead.getByRole("link", { name: "Year" }).click();
    await expect(page.getByRole("heading", { name: "The year ahead" })).toBeVisible();
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await expect(ahead.getByText("Monday checkpoints")).toHaveCount(0);
    await expect(ahead.getByText(/^Pay: £2,093\.30 a month$/)).toBeVisible();

    await ahead.getByRole("button", { name: "Put every goal back" }).click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(ahead.getByText(`Without: ${GOAL}.`)).toHaveCount(0);
    await page.reload();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(legend.getByText(GOAL, { exact: true })).toBeVisible();
    await ahead.getByRole("link", { name: "13 weeks" }).click();
    await expect(page.getByRole("heading", { name: "The next 13 weeks" })).toBeVisible();
    await expect(checkpoints).toHaveText(before ?? "");
  } finally {
    await putBack(page, request);
  }
});

test("a goal left out is left out of This week too: safe-to-spend changes on the tap and after a reload", async ({
  page,
  request,
}) => {
  page.on("dialog", (dialog) => void dialog.accept());
  const { goals, pay, plan, ahead } = parts(page);
  const week = page.getByRole("region", { name: "This week" });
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
    // Kept in the account with £300 set aside: safe-to-spend holds it back.
    await goals.getByText("Add a goal").click();
    await goals.getByLabel("What it's for").fill(GOAL);
    await goals.getByLabel("Target (£)").fill("2400");
    await goals.getByLabel("Saved so far (£)").fill("300");
    await goals.getByLabel("Kept").selectOption("account");
    await goals.getByRole("button", { name: "Add the goal" }).click();
    await expect(goals.getByText(GOAL, { exact: true })).toBeVisible();

    const safe = week.getByText(/^(Enough for|Nothing spare)/);
    const note = week.getByText(`These numbers leave out ${GOAL}.`);
    await expect(safe).toBeVisible();
    await expect(note).toHaveCount(0);
    const before = await safe.textContent();

    const chip = ahead.getByRole("group", { name: "Goals in the charts" }).getByRole("button", { name: GOAL });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await expect(note).toBeVisible();
    await expect(safe).not.toHaveText(before ?? "");
    const without = await safe.textContent();

    await page.reload();
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await expect(note).toBeVisible();
    await expect(safe).toHaveText(without ?? "");

    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(note).toHaveCount(0);
    await expect(safe).toHaveText(before ?? "");
  } finally {
    await putBack(page, request);
  }
});
