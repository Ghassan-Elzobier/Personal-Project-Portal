import { expect, test, type Page } from "@playwright/test";
import { FAKE_ASANA_WORK, FIXED_NOW } from "./env";

// Today names the owner's own work in their job's Asana that is late, or due today
// or tomorrow, in Needs attention, with a link to /work-asana. A colleague's
// milestone never shows. When the work Asana can't be read, Today still loads with
// its other lines and simply leaves the Work lines out. Against the made-up Asana
// (e2e/fake-asana-work.mjs), where "Example overdue report" was due 12 Nov and the
// suite's clock is Monday 16 Nov. Today shows Needs attention only once there is
// work in the plan, so each test adds a task of its own and deletes it again.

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

/** Adds a client with a project whose milestone is due today, for a Needs attention line that isn't work. */
async function addClientMilestone(page: Page, client: string, project: string, milestone: string) {
  await page.goto("/clients");
  await page.getByLabel("Client name").fill(client);
  await page.getByRole("button", { name: "Add client", exact: true }).click();
  const region = page.getByRole("region", { name: client, exact: true });
  await region.getByLabel(`New project for ${client}`, { exact: true }).fill(project);
  await region.getByRole("button", { name: "Add project", exact: true }).click();
  await expect(region.getByRole("heading", { name: project, exact: true })).toBeVisible();
  await page.getByLabel(`New milestone for ${project}`, { exact: true }).fill(milestone);
  await page.getByLabel(`Due day of the new milestone for ${project}`, { exact: true }).fill(FIXED_NOW.slice(0, 10));
  await region.getByRole("button", { name: "Add milestone", exact: true }).click();
  await expect(page.getByRole("list", { name: `Milestones of ${project}` }).getByText(milestone)).toBeVisible();
}

async function deleteClient(page: Page, name: string) {
  await page.goto("/clients");
  const remove = page.getByRole("button", { name: `Delete client ${name}`, exact: true });
  if ((await remove.count()) === 0) return;
  page.once("dialog", (dialog) => void dialog.accept());
  await remove.click();
  await expect(page.getByRole("region", { name, exact: true })).toHaveCount(0);
}

test("Today names the owner's overdue work and links to Work Asana, never a colleague's milestone", async ({
  page,
}) => {
  const task = unique("Example task");
  try {
    await addTask(page, task);
    await page.goto("/");
    const attention = page.getByRole("region", { name: "Needs attention" });
    const line = attention.getByRole("link", { name: WORK_LINE, exact: true });
    await expect(line).toBeVisible();
    await expect(line).toHaveAttribute("href", "/work-asana");
    await expect(page.getByText("Example team launch")).toHaveCount(0);
    // Due later in the week, or someone else's: not today's business.
    await expect(page.getByText("Example sensor check")).toHaveCount(0);
    await expect(page.getByText("Example colleague's task")).toHaveCount(0);

    await line.click();
    await expect(page).toHaveURL(/\/work-asana$/);
  } finally {
    await deleteTask(page, task);
  }
});

test("when the work Asana can't be read, Today still loads with its other lines and no Work line", async ({
  page,
  request,
}) => {
  const task = unique("Example task");
  const client = unique("Example Client");
  const project = unique("Example glossary");
  const milestone = unique("Example first version");
  try {
    await addTask(page, task);
    await addClientMilestone(page, client, project, milestone);
    await request.post(`${FAKE_ASANA_WORK}/__closed_workspace`);

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
    const attention = page.getByRole("region", { name: "Needs attention" });
    await expect(
      attention.getByRole("link", { name: `Client: ${milestone}, ${project}, due today.`, exact: true }),
    ).toBeVisible();
    await expect(attention.getByText(/^Work: /)).toHaveCount(0);
    await expect(page.getByText("Example overdue report")).toHaveCount(0);
  } finally {
    await deleteClient(page, client);
    await deleteTask(page, task);
  }
});
