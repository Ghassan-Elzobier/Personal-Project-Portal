import { expect, test, type Page } from "@playwright/test";
import { connectClaude } from "./connector";
import { FAKE_ASANA_WORK } from "./env";

// The Work Asana page: the owner's own tasks and milestones in their job's Asana,
// read live from the made-up Asana (e2e/fake-asana-work.mjs). A task added, moved,
// renamed or done here, or by Claude, shows at once and after a reload. Work
// assigned to someone else, or in another workspace, never shows and can't be
// changed. Each test puts the made-up Asana back as it started.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

test.afterEach(async ({ request }) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
});

/** An item's card, found by its name. */
const card = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

test("only the owner's own open work shows, grouped by when it is due", async ({ page }) => {
  await page.goto("/work-asana");
  await expect(page.getByRole("heading", { name: "Work Asana", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Overdue" }).getByText("Example overdue report")).toBeVisible();
  await expect(page.getByRole("region", { name: "This week" }).getByText("Example sensor check")).toBeVisible();
  await expect(page.getByRole("region", { name: "Milestones" }).getByText("Example design review")).toBeVisible();
  await expect(page.getByText("Example colleague's task")).toHaveCount(0);
  await expect(page.getByText("Example task in another workspace")).toHaveCount(0);
  // Only the project in the work workspace is offered for new work.
  const project = page.getByLabel("Project");
  await expect(project.getByRole("option", { name: "Example Product" })).toHaveCount(1);
  await expect(project.getByRole("option", { name: "Example Elsewhere" })).toHaveCount(0);
});

test("a task added on the page shows at once and after a reload, moves, is renamed and is done", async ({ page }) => {
  await page.goto("/work-asana");
  await page.getByLabel("What it is").fill("Example new task");
  await page.getByLabel("Due", { exact: true }).fill("2026-11-18");
  await page.getByRole("button", { name: "Add to Asana", exact: true }).click();
  await expect(page.getByLabel("What it is")).toHaveValue("");
  const week = page.getByRole("region", { name: "This week" });
  await expect(week.getByRole("heading", { name: "Example new task", exact: true })).toBeVisible();
  await page.reload();
  await expect(week.getByRole("heading", { name: "Example new task", exact: true })).toBeVisible();

  // A later day moves it out of this week.
  await page.getByLabel("Due day of Example new task").fill("2026-12-10");
  await expect(
    page.getByRole("region", { name: "Later" }).getByRole("heading", { name: "Example new task", exact: true }),
  ).toBeVisible();

  // Renamed, and still there after a reload.
  const item = card(page, "Example new task");
  await item.getByText("Rename").click();
  await item.getByLabel("New name for Example new task").fill("Example renamed task");
  await item.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("heading", { name: "Example renamed task", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Example renamed task", exact: true })).toBeVisible();

  // Done takes it off the page.
  await page.getByRole("button", { name: "Mark Example renamed task done" }).click();
  await expect(page.getByRole("heading", { name: "Example renamed task", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Example renamed task", exact: true })).toHaveCount(0);
});

test("Claude lists, adds and changes the owner's work, and is refused anyone else's", async ({ page, request }) => {
  const claude = await connectClaude(page, request);
  try {
    const tools = await claude.tools();
    const annotations = (name: string) => tools.find((t) => t.name === name)?.annotations;
    expect(annotations("list_work_tasks")).toMatchObject({ readOnlyHint: true });
    expect(annotations("add_work_task")).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(annotations("update_work_task")).toMatchObject({ readOnlyHint: false, destructiveHint: false });

    const list = await claude.call("list_work_tasks");
    expect(list.isError, list.text).toBe(false);
    const listed = JSON.parse(list.text) as {
      milestones: { gid: string; name: string }[];
      overdue: { name: string }[];
      this_week: { name: string }[];
      projects: { project_gid: string }[];
    };
    expect(listed.milestones.map((m) => m.name)).toEqual(["Example design review"]);
    expect(listed.overdue.map((t) => t.name)).toEqual(["Example overdue report"]);
    expect(listed.projects.map((p) => p.project_gid)).toEqual(["9001"]);
    expect(list.text).not.toContain("colleague");
    expect(list.text).not.toContain("another workspace");

    const added = await claude.call("add_work_task", {
      name: "Example milestone from Claude",
      kind: "milestone",
      due_on: "2026-12-11",
      project_gid: "9001",
    });
    expect(added.isError, added.text).toBe(false);
    const gid = (JSON.parse(added.text) as { item: { gid: string } }).item.gid;

    const elsewhere = await claude.call("add_work_task", { name: "Example", project_gid: "9002" });
    expect(elsewhere.isError, "a project outside the work workspace is refused").toBe(true);

    const moved = await claude.call("update_work_task", { gid, due_on: "2026-12-18" });
    expect(moved.isError, moved.text).toBe(false);
    await page.goto("/work-asana");
    const milestones = page.getByRole("region", { name: "Milestones" });
    await expect(milestones.getByRole("heading", { name: "Example milestone from Claude", exact: true })).toBeVisible();

    const theirs = await claude.call("update_work_task", { gid: "6004", completed: true });
    expect(theirs.isError, "a colleague's task can't be changed").toBe(true);
    const otherWorkspace = await claude.call("update_work_task", { gid: "6005", completed: true });
    expect(otherWorkspace.isError, "a task in another workspace can't be changed").toBe(true);
  } finally {
    await claude.disconnect();
  }
});
