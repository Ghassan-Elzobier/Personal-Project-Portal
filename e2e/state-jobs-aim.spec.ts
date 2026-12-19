import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { connectClaude } from "./connector";

// Applications says what came of the applications sent in the last eight weeks, one
// row per fit group: how many were sent and how many reached interview, ever (#398).
// A role taken to interview and then turned down still counts as reaching interview.
// The role is made up and added by hand. Claude's tools move it on, because they date
// the application by the suite's pinned clock (Monday 16 November 2026), where the
// page's own save dates it by the database's. It can't be deleted, so it ends
// rejected, out of everything in progress. Checked at 412 px and 360 px.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

async function checkOutcomes(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/jobs?view=applications");
  const region = page.getByRole("region", { name: "What came of them" });
  await expect(region.getByRole("heading", { name: "What came of them" })).toBeVisible();
  const rows = region.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Close fits");
  await expect(rows.nth(1)).toContainText("One gap");
  await expect(rows.nth(2)).toContainText("Stretch or too little to judge");
  await expect(region.getByText(/[1-9]\d* reached interview/).first()).toBeVisible();

  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(sideways, `the page does not scroll sideways at ${width} px`).toBe(false);
}

test("an application that reached interview and was then turned down still shows under What came of them", async ({
  page,
  request,
}) => {
  const title = unique("Rendering engineer");
  await page.goto("/jobs?view=sources");
  const byHand = page.getByRole("region", { name: "Add a role by hand" });
  await byHand.getByLabel("Role title").fill(title);
  await byHand.getByLabel("Employer").fill("Example Ltd");
  await byHand.getByRole("button", { name: "Add role" }).click();
  await expect(page.getByLabel(`Role: ${title}`)).toBeVisible();

  const claude = await connectClaude(page, request);
  let roleId = "";
  const move = async (stage: string) => {
    const answer = await claude.call("jobs_set_next_step", {
      role_id: roleId,
      next_action: "",
      next_action_on: null,
      stage,
    });
    expect(answer.isError, answer.text).toBe(false);
  };
  try {
    const listed = JSON.parse((await claude.call("jobs_applications")).text) as {
      applications: { role_id: string; title: string }[];
    };
    roleId = String(listed.applications.find((r) => r.title === title)?.role_id ?? "");
    expect(roleId, "the saved role is listed").not.toBe("");

    await move("applied");
    await move("interview");
    await move("rejected");
    roleId = "";

    await checkOutcomes(page, 412);
    await page.reload();
    await checkOutcomes(page, 360);

    const scan = await new AxeBuilder({ page })
      .include("main")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    const serious = scan.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => `${v.id}: ${v.help}`);
    expect(serious, "no serious accessibility issues").toEqual([]);
  } finally {
    // Wherever it stopped, take the role out of everything in progress.
    if (roleId) await move("rejected");
    await claude.disconnect();
  }
});
