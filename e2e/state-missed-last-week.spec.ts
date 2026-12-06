import { expect, test, type Page } from "@playwright/test";
import { connectClaude } from "./connector";

// A task whose only slot was last week, missed and not done, used to vanish from the
// Schedule when the week turned: off this week's grid, and left out of To plan because
// it had a time. It now comes back under To plan reading "Missed", and Plan gives it a
// new time this week. The test makes its own task and deletes it again.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

/** Friday of the week before the suite's pinned Monday, 16 November 2026. */
const LAST_FRIDAY = "2026-11-13";

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

/** Adds a task and returns its id, from the link the Tasks page gives it. */
async function addTask(page: Page, name: string): Promise<string> {
  await page.goto("/tasks");
  await page.getByLabel("New task name").first().fill(name);
  await page.getByLabel("New task name").first().press("Enter");
  const link = page.getByRole("link", { name });
  await expect(link).toBeVisible();
  const gid = /[?&]task=(\d+)/.exec((await link.getAttribute("href")) ?? "")?.[1] ?? "";
  expect(gid, "the task's link carries its id").not.toBe("");
  return gid;
}

async function deleteTask(page: Page, name: string) {
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/tasks");
  const link = page.getByRole("link", { name });
  if ((await link.count()) === 0) return;
  await link.click();
  await page.getByRole("button", { name: "Delete task" }).click();
  await expect(page.getByRole("link", { name })).toHaveCount(0);
}

test("a task missed last week comes back under To plan reading Missed, and Plan gives it a time this week", async ({
  page,
  request,
}) => {
  const name = unique("Example recap");
  const gid = await addTask(page, name);
  try {
    const claude = await connectClaude(page, request);
    try {
      const planned = await claude.call("schedule_task", {
        task_gid: gid,
        date: LAST_FRIDAY,
        start: "18:00",
        minutes: 60,
      });
      expect(planned.isError, planned.text).toBe(false);
    } finally {
      await claude.disconnect();
    }

    await page.goto("/schedule");
    const toPlan = page.locator("aside").filter({ has: page.getByRole("heading", { name: "To plan" }) });
    const row = toPlan.locator("li[draggable]").filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row).toContainText("Missed 13 Nov");
    await expect(toPlan).not.toContainText("Every open task has a time.");

    // Plan opens the new-block form with this task picked.
    await row.getByRole("button", { name: "Plan" }).click();
    await expect(page.getByRole("combobox", { name: "Task" })).toHaveValue(gid);

    // Planned this week, it leaves To plan, and stays gone after a reload.
    await page.getByRole("button", { name: "Plan it" }).click();
    await expect(row).toHaveCount(0);
    await page.reload();
    await expect(toPlan.getByRole("heading", { name: "To plan" })).toBeVisible();
    await expect(row).toHaveCount(0);
  } finally {
    await deleteTask(page, name);
  }
});
