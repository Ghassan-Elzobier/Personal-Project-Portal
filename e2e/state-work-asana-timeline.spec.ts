import { expect, test } from "@playwright/test";
import { connectClaude } from "./connector";
import { FAKE_ASANA_WORK } from "./env";

// The Work Asana timeline and project view, against the made-up Asana
// (e2e/fake-asana-work.mjs). The owner's work shows as bars and diamonds by
// project; a colleague's milestone in an allowed project shows too, read only, but
// never a colleague's task or anything from another workspace. Start days and
// sections set on the page or by Claude show at once and after a reload. Each test
// puts the made-up Asana back as it started.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

test.afterEach(async ({ request }) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
});

test("the timeline shows the owner's work and a colleague's milestone, and nothing else", async ({ page }) => {
  await page.goto("/work-asana?view=timeline");
  await expect(page.getByRole("link", { name: "Timeline" })).toHaveAttribute("aria-current", "true");
  const lane = page.getByRole("region", { name: "Example Product", exact: true });
  await expect(lane.getByText("Example sensor check", { exact: true })).toBeVisible();
  await expect(lane.getByRole("img", { name: "16 Nov to 19 Nov" })).toBeVisible();
  await expect(lane.getByText("Example design review", { exact: true })).toBeVisible();
  await expect(lane.getByText("Example team launch (a colleague's)", { exact: true })).toBeVisible();
  await expect(page.getByText("Example colleague's task")).toHaveCount(0);
  await expect(page.getByText("Example outside milestone")).toHaveCount(0);
  await expect(page.getByText("Example task in another workspace")).toHaveCount(0);

  // Later weeks, then back to now, keep the timeline view.
  await page.getByRole("link", { name: "Four weeks later" }).click();
  await expect(page).toHaveURL(/view=timeline&from=/);
  await page.getByRole("link", { name: "Now", exact: true }).click();
  await expect(page).toHaveURL(/\/work-asana\?view=timeline$/);
});

test("by project, work sits in its section; a start day and a move show at once and after a reload", async ({
  page,
}) => {
  await page.goto("/work-asana?view=projects");
  const doing = page.getByRole("region", { name: "Example Product · Example Doing", exact: true });
  const todo = page.getByRole("region", { name: "Example Product · Example To do", exact: true });
  await expect(doing.getByRole("heading", { name: "Example sensor check", exact: true })).toBeVisible();
  await expect(todo.getByRole("heading", { name: "Example overdue report", exact: true })).toBeVisible();

  // A start day on a task that has a due day.
  await page.getByLabel("Start day of Example overdue report").fill("2026-11-09");
  await expect(todo.getByText("From 9 Nov", { exact: true })).toBeVisible();
  await page.reload();
  await expect(todo.getByText("From 9 Nov", { exact: true })).toBeVisible();

  // Moved to Doing, and still there after a reload.
  await page
    .getByLabel("Section of Example overdue report in Example Product")
    .selectOption({ label: "Example Doing" });
  await expect(doing.getByRole("heading", { name: "Example overdue report", exact: true })).toBeVisible();
  await page.reload();
  await expect(doing.getByRole("heading", { name: "Example overdue report", exact: true })).toBeVisible();
  await expect(todo.getByRole("heading", { name: "Example overdue report", exact: true })).toHaveCount(0);
});

test("a task added with a start day and a section lands there, and shows as a bar", async ({ page }) => {
  await page.goto("/work-asana?view=projects");
  await page.getByLabel("What it is").fill("Example planned work");
  await page.getByLabel("Due", { exact: true }).fill("2026-12-04");
  await page.getByLabel("Starts").fill("2026-11-23");
  // A label around a select also takes the chosen option's text, so the add form's is found within the form.
  await page
    .getByRole("region", { name: "Add to Asana" })
    .getByLabel("Section")
    .selectOption({ label: "Example Doing" });
  await page.getByRole("button", { name: "Add to Asana", exact: true }).click();
  const doing = page.getByRole("region", { name: "Example Product · Example Doing", exact: true });
  await expect(doing.getByRole("heading", { name: "Example planned work", exact: true })).toBeVisible();
  await page.goto("/work-asana?view=timeline");
  await expect(page.getByRole("img", { name: "23 Nov to 4 Dec" })).toBeVisible();
});

test("Claude plans with start days and sections, sees the team's milestones, and can't change them", async ({
  page,
  request,
}) => {
  const claude = await connectClaude(page, request);
  try {
    const list = await claude.call("list_work_tasks");
    expect(list.isError, list.text).toBe(false);
    const listed = JSON.parse(list.text) as {
      team_milestones: { gid: string; name: string; mine: boolean }[];
      by_project: { project: string; section: string | null; gids: string[] }[];
      projects: { project_gid: string; sections: { section_gid: string; name: string }[] }[];
    };
    expect(listed.team_milestones.map((m) => [m.name, m.mine])).toEqual([["Example team launch", false]]);
    expect(listed.by_project.find((g) => g.section === "Example Doing")?.gids).toEqual(["6002"]);
    expect(listed.projects[0].sections.map((x) => x.name)).toEqual(["Example To do", "Example Doing"]);
    expect(list.text).not.toContain("outside");

    const noDue = await claude.call("add_work_task", { name: "Example", start_on: "2026-11-20" });
    expect(noDue.isError, "a start day needs a due day").toBe(true);

    const added = await claude.call("add_work_task", {
      name: "Example from Claude",
      start_on: "2026-11-24",
      due_on: "2026-11-27",
      project_gid: "9001",
      section_gid: "9102",
    });
    expect(added.isError, added.text).toBe(false);
    const item = (JSON.parse(added.text) as { item: { gid: string; start_on: string; places: { section: string }[] } })
      .item;
    expect(item.start_on).toBe("2026-11-24");
    expect(item.places[0].section).toBe("Example Doing");

    const moved = await claude.call("update_work_task", { gid: item.gid, section_gid: "9101", start_on: null });
    expect(moved.isError, moved.text).toBe(false);
    const after = (JSON.parse(moved.text) as { item: { start_on: string | null; places: { section: string }[] } }).item;
    expect(after.start_on).toBeNull();
    expect(after.places[0].section).toBe("Example To do");

    const late = await claude.call("update_work_task", { gid: item.gid, start_on: "2026-12-01" });
    expect(late.isError, "a start day after the due day is refused").toBe(true);
    const outside = await claude.call("update_work_task", { gid: item.gid, section_gid: "9201" });
    expect(outside.isError, "a section in another workspace is refused").toBe(true);
    const theirs = await claude.call("update_work_task", { gid: "6006", due_on: "2027-02-01" });
    expect(theirs.isError, "a colleague's milestone can't be changed").toBe(true);
  } finally {
    await claude.disconnect();
  }
});
