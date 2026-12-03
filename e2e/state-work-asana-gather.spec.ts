import { expect, test } from "@playwright/test";
import { connectClaude } from "./connector";
import { FAKE_ASANA_WORK } from "./env";

// Gathering into the owner's private project, against the made-up Asana
// (e2e/fake-asana-work.mjs), where it is "Example My Work". Opening Work Asana
// adds every open task and milestone assigned to the owner to it, as well as their
// own projects, never a colleague's; new work goes into it too, and Sync now runs it
// again. Each test puts the made-up Asana back as it started.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

test.afterEach(async ({ request }) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
});

const myWork = async (request: import("@playwright/test").APIRequestContext) => {
  const answer = await request.get(`${FAKE_ASANA_WORK}/tasks?project=9003&completed_since=now`, {
    headers: { Authorization: "Bearer e2e-made-up-work-token" },
  });
  return ((await answer.json()) as { data: { name: string }[] }).data.map((t) => t.name).sort();
};

test("opening Work Asana gathers the owner's open work into their private project, and nothing else", async ({
  page,
  request,
}) => {
  // Other suites open the page too, so start from the made-up Asana as it began.
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
  expect(await myWork(request)).toEqual([]);
  await page.goto("/work-asana");
  await expect(page.getByText("Everything assigned to you is also in")).toBeVisible();
  expect(await myWork(request)).toEqual(["Example design review", "Example overdue report", "Example sensor check"]);

  // By project, still in its own project and section, and shown once: the private
  // project only holds a copy.
  await page.goto("/work-asana?view=projects");
  await expect(
    page
      .getByRole("region", { name: "Example Product · Example Doing", exact: true })
      .getByRole("heading", { name: "Example sensor check", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Example sensor check", exact: true })).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Example My Work", exact: true })).toHaveCount(0);

  // Sync now runs it again, and changes nothing that is already there.
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByText("Your work is gathered.")).toBeVisible();
  expect(await myWork(request)).toEqual(["Example design review", "Example overdue report", "Example sensor check"]);
});

test("work Claude adds goes into its project and the private project", async ({ page, request }) => {
  const claude = await connectClaude(page, request);
  try {
    const added = await claude.call("add_work_task", {
      name: "Example gathered from the start",
      due_on: "2026-11-25",
      project_gid: "9001",
    });
    expect(added.isError, added.text).toBe(false);
    const places = (JSON.parse(added.text) as { item: { places: { project: string }[] } }).item.places;
    expect(places.map((p) => p.project)).toEqual(["Example Product", "Example My Work"]);

    const list = await claude.call("list_work_tasks");
    const gathered = (JSON.parse(list.text) as { gathered_into_private_project: { project: string } })
      .gathered_into_private_project;
    expect(gathered.project).toBe("Example My Work");
    expect(await myWork(request)).not.toContain("Example colleague's task");
    expect(await myWork(request)).not.toContain("Example team launch");
  } finally {
    await claude.disconnect();
  }
});

test("a project the owner gets work in is added to their portfolio, and offered for new work", async ({
  page,
  request,
}) => {
  const portfolio = async () =>
    ((await (await request.get(`${FAKE_ASANA_WORK}/__portfolio`)).json()) as { items: string[] }).items;
  expect(await portfolio()).toEqual(["9001"]);
  await request.post(`${FAKE_ASANA_WORK}/__side`);
  await page.goto("/work-asana");
  await expect(page.getByText("Every project you have work in is in")).toBeVisible();
  // The side project joins; the private project never does.
  expect(await portfolio()).toEqual(["9001", "9004"]);
  await page.reload();
  const project = page.getByLabel("Project");
  await expect(project.getByRole("option", { name: "Example Side Project" })).toHaveCount(1);
  await expect(project.getByRole("option", { name: "Example My Work" })).toHaveCount(0);
});

test("a portfolio Asana won't open leaves the lists, adding and the private project working", async ({
  page,
  request,
}) => {
  await request.post(`${FAKE_ASANA_WORK}/__no_portfolio`);
  await page.goto("/work-asana");
  await expect(page.getByText("Portfolio not filled")).toBeVisible();
  await expect(page.getByText("Everything assigned to you is also in")).toBeVisible();
  expect(await myWork(request)).toEqual(["Example design review", "Example overdue report", "Example sensor check"]);
  // The projects WORK_ASANA_PROJECTS names are still offered for new work.
  await expect(page.getByLabel("Project").getByRole("option", { name: "Example Product" })).toHaveCount(1);
});
