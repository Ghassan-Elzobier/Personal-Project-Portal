import { expect, test, type Page } from "@playwright/test";
import { FAKE_ASANA_WORK } from "./env";

// Today waits at most 3 s for the work Asana. Asking who the token belongs to and
// reading the owner's open tasks start together, so an Asana that takes 2 s for
// each still makes it in time and the Work line shows. Against the made-up Asana
// (e2e/fake-asana-work.mjs, POST /__slow), with the suite's clock on Monday 16 Nov.
// Today shows Needs attention only once there is work in the plan, so the test adds
// a task of its own and deletes it again, and puts the made-up Asana back.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

const WORK_LINE = "Work: Example overdue report, overdue since 12 Nov.";

test.beforeEach(async ({ request }) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
});

test.afterEach(async ({ request }) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
});

async function addTask(page: Page, name: string) {
  await page.goto("/tasks");
  await page.getByLabel("New task name").first().fill(name);
  await page.getByLabel("New task name").first().press("Enter");
  await expect(page.getByRole("link", { name })).toBeVisible();
}

async function deleteTask(page: Page, name: string) {
  page.once("dialog", (dialog) => void dialog.accept());
  await page.goto("/tasks");
  const link = page.getByRole("link", { name });
  if ((await link.count()) === 0) return;
  await link.click();
  await page.getByRole("button", { name: "Delete task" }).click();
  await expect(page.getByRole("link", { name })).toHaveCount(0);
}

test("Today still shows the Work line when Asana takes 2 s to say who you are and 2 s to list your tasks", async ({
  page,
  request,
}) => {
  const task = unique("Example task");
  try {
    await addTask(page, task);
    const slow = await request.post(`${FAKE_ASANA_WORK}/__slow`, { data: { data: { ms: 2000 } } });
    expect(slow.ok()).toBe(true);

    await page.goto("/");
    const attention = page.getByRole("region", { name: "Needs attention" });
    await expect(attention.getByRole("link", { name: WORK_LINE, exact: true })).toBeVisible();
  } finally {
    await request.post(`${FAKE_ASANA_WORK}/__reset`);
    await deleteTask(page, task);
  }
});
