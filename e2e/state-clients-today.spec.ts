import { expect, test, type Page } from "@playwright/test";
import { FIXED_NOW } from "./env";

// A client milestone due on the pinned today, added on the Clients page, shows in
// Today's Needs attention with a link to /clients, at once and after a reload. Once
// the client accepts it, Today no longer shows it. The client is made up, and the
// test deletes it at the end, which takes its project and milestone with it, and
// the task it adds so that Today shows Needs attention at all.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

// Today shows what needs attention only once there is work in the plan, so the test adds a task
// of its own and deletes it again, as the job-hunt save tests do.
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

/** Deletes a client through the Clients page, if it is there. */
async function deleteOnPage(page: Page, name: string) {
  await page.goto("/clients");
  const remove = page.getByRole("button", { name: `Delete client ${name}`, exact: true });
  if ((await remove.count()) === 0) return;
  page.once("dialog", (dialog) => void dialog.accept());
  await remove.click();
  await expect(page.getByRole("region", { name, exact: true })).toHaveCount(0);
}

test("a client milestone due today shows on Today until the client accepts it", async ({ page }) => {
  const client = unique("Example Client");
  const project = unique("Example glossary");
  const milestone = unique("Example first version");
  const task = unique("Example task");
  const today = FIXED_NOW.slice(0, 10);
  try {
    await addTask(page, task);
    await page.goto("/clients");
    await page.getByLabel("Client name").fill(client);
    await page.getByRole("button", { name: "Add client", exact: true }).click();
    const region = page.getByRole("region", { name: client, exact: true });
    await region.getByLabel(`New project for ${client}`, { exact: true }).fill(project);
    await region.getByRole("button", { name: "Add project", exact: true }).click();
    await expect(region.getByRole("heading", { name: project, exact: true })).toBeVisible();
    await page.getByLabel(`New milestone for ${project}`, { exact: true }).fill(milestone);
    await page.getByLabel(`Due day of the new milestone for ${project}`, { exact: true }).fill(today);
    await region.getByRole("button", { name: "Add milestone", exact: true }).click();
    await expect(page.getByRole("list", { name: `Milestones of ${project}` }).getByText(milestone)).toBeVisible();

    // On Today, one line in Needs attention that opens the Clients page.
    await page.goto("/");
    const attention = page.getByRole("region", { name: "Needs attention" });
    const line = attention.getByRole("link", { name: `Client: ${milestone}, ${project}, due today.`, exact: true });
    await expect(line).toBeVisible();
    await expect(line).toHaveAttribute("href", "/clients");
    await page.reload();
    await expect(line).toBeVisible();

    // Accepted on the Clients page: the line leaves Today, after a reload too.
    await line.click();
    await expect(page).toHaveURL(/\/clients$/);
    const accepted = page.getByRole("button", { name: `Accepted: ${milestone}` });
    await accepted.click();
    await expect(accepted).toHaveAttribute("aria-pressed", "true");
    await page.goto("/");
    await expect(page.getByText(milestone)).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(milestone)).toHaveCount(0);
  } finally {
    await deleteOnPage(page, client);
    await deleteTask(page, task);
  }
});
