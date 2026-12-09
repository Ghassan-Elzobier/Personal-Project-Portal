import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { FIXED_NOW } from "./env";

// Work's phone More menu is long, so its links sit under section headings, with
// the plan (Schedule, Tasks) at the top. Life's short menu stays one list.

const WORK_MENU = [
  "Tasks",
  "Schedule",
  "Compass",
  "Log a session",
  "Sunday update",
  "Timeline",
  "Lab",
  "Book",
  "Lessons",
  "Roadmap",
  "Job hunt",
  "Progress",
  "People",
  "Clients",
  "Work Asana",
  "Claude",
  "Design",
  "Errors",
];

async function openMore(page: Page, path: string) {
  await page.clock.setFixedTime(new Date(FIXED_NOW));
  await page.goto(path);
  const bar = page.locator("nav[aria-label='Main']").last();
  await bar.locator("summary", { hasText: "More" }).click();
  return bar.locator("details");
}

async function seriousIssues(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.help}, e.g. ${v.nodes[0]?.target.join(" ")}`);
}

test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "pixel-7", "The phone's tab bar, at the owner's size");
});

test("Work's More menu shows Plan, Study, Work and Portal, with Schedule and Tasks under Plan", async ({ page }) => {
  // Study belongs to Work, so Today after it opens in the Work space.
  await page.goto("/study");
  const menu = await openMore(page, "/");
  const headings = menu.getByRole("group");
  await expect(headings).toHaveCount(4);
  const names = await headings.evaluateAll((gs) =>
    gs.map((g) => document.getElementById(g.getAttribute("aria-labelledby") ?? "")?.textContent),
  );
  expect(names).toEqual(["Plan", "Study", "Work", "Portal"]);
  const plan = menu.getByRole("group", { name: "Plan" });
  await expect(plan.getByRole("link", { name: "Schedule", exact: true })).toBeVisible();
  await expect(plan.getByRole("link", { name: "Tasks", exact: true })).toBeVisible();
});

test("Work's More menu holds the same links, every one opens, and the headings are not links", async ({ page }) => {
  await page.goto("/study");
  const menu = await openMore(page, "/");
  const links = menu.getByRole("link");
  const titles = (await links.allTextContents()).map((t) => t.replace(/ \(mentor view\)$/, ""));
  expect(titles.toSorted()).toEqual(WORK_MENU.toSorted());
  for (const heading of ["Plan", "Study", "Work", "Portal"])
    await expect(menu.getByRole("link", { name: heading, exact: true })).toHaveCount(0);
  for (const href of await links.evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""))) {
    const response = await page.request.get(href);
    expect(response.status(), href).toBeLessThan(400);
  }
});

test("Life's short More menu has no headings", async ({ page }) => {
  const menu = await openMore(page, "/life");
  await expect(menu.getByRole("link").first()).toBeVisible();
  expect(await menu.getByRole("link").count()).toBeLessThanOrEqual(8);
  await expect(menu.getByRole("group")).toHaveCount(0);
});

test("More opened on Today is accessible", async ({ page }) => {
  await page.goto("/study");
  await openMore(page, "/");
  expect(await seriousIssues(page), "serious accessibility issues").toEqual([]);
});

test("More opened on Lessons is accessible, and Lessons stays current inside Study", async ({ page }) => {
  const menu = await openMore(page, "/study/learn");
  const lessons = menu.getByRole("group", { name: "Study" }).getByRole("link", { name: "Lessons", exact: true });
  await expect(lessons).toHaveAttribute("aria-current", "page");
  await expect(menu.locator("summary")).toHaveAttribute("aria-current", "true");
  expect(await seriousIssues(page), "serious accessibility issues").toEqual([]);
});
