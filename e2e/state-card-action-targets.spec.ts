import { expect, test, type Page } from "@playwright/test";
import { ownerDatabase } from "./owner-database";

// The card actions on Meals and Schedule are 44 px tall for a thumb (#291), like
// those on Today (e2e/card-action-targets.spec.ts). The seeded week has a cook done,
// so Pick again shows only on a freshly planned next week: the test plans one through
// the page and puts the plans back as they were. On Schedule, without Google, the
// card action is the add dialog's Close, which opens without saving anything.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const MIN = 43.5;

async function expectThumbSized(page: Page) {
  const all = await page.locator(".card-action").all();
  expect(all.length, "there are card actions to measure").toBeGreaterThan(0);
  const small: string[] = [];
  for (const target of all) {
    const box = await target.boundingBox();
    if (!box || box.height < MIN)
      small.push(`"${(await target.textContent())?.trim()}" is ${Math.round(box?.height ?? 0)} px tall`);
  }
  expect(small, `targets under ${MIN} px`).toEqual([]);
}

type Plans = { plans: { start: string; data: unknown }[] };

test("Pick again and Make it a week on Meals are thumb-sized", async ({ page }) => {
  page.on("dialog", (dialog) => void dialog.accept());
  const db = await ownerDatabase();
  const before = (await db.call<Plans>("life_read", { p_since: "2026-11-01" })).plans;
  try {
    await page.goto("/life?week=next");
    const plan = page.getByRole("button", { name: "Plan a batch week" });
    const again = page.getByRole("button", { name: "Pick again" });
    await expect(plan.or(again).first()).toBeVisible();
    if (await plan.isVisible()) await plan.click();
    await expect(again).toBeVisible();
    await expect(page.getByRole("button", { name: /^Make it a / })).toBeVisible();
    await expectThumbSized(page);
  } finally {
    const after = (await db.call<Plans>("life_read", { p_since: "2026-11-01" })).plans;
    for (const p of after) {
      const was = before.find((b) => b.start === p.start);
      await db.call("life_save_plan", { p_start: p.start, p_data: was ? was.data : null });
    }
  }
});

test("the Schedule dialog's Close is thumb-sized", async ({ page }) => {
  await page.goto("/schedule");
  const add = page.getByRole("button", { name: /^Add to / });
  await expect(page.getByLabel(/^Schedule for /).first()).toBeAttached();
  if (await add.isVisible()) await add.click();
  else
    await page
      .getByLabel(/^Schedule for /)
      .first()
      .click({ position: { x: 4, y: 4 } });
  await expect(page.getByRole("dialog").getByRole("button", { name: "Close" })).toBeVisible();
  await expectThumbSized(page);
});
