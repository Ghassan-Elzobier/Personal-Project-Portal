import { expect, test } from "@playwright/test";
import { connectClaude } from "./connector";
import { FAKE_ASANA_WORK } from "./env";

// A project Asana won't open any more (moved, deleted or no longer shared) is left
// out of the Work Asana read and named, and the owner's work still shows: one lost
// project must never stop the whole read. When the token can't see the work
// workspace at all, the page says that rather than "not in your work Asana".
// Against the made-up Asana (e2e/fake-asana-work.mjs); each test puts it back as
// it started.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

test.afterEach(async ({ request }) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
});

test("a project Asana won't open is left out and named, and the owner's work still shows", async ({
  page,
  request,
}) => {
  // Other suites open the page too, so start from the made-up Asana as it began.
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
  await request.post(`${FAKE_ASANA_WORK}/__lost_project`);
  await page.goto("/work-asana");
  await expect(page.getByText("Projects left out")).toBeVisible();
  await expect(page.getByText("Asana would not open project '9009'")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Example sensor check", exact: true })).toBeVisible();
  // The projects Asana still opens are offered for new work.
  await expect(page.getByLabel("Project").getByRole("option", { name: "Example Product" })).toHaveCount(1);

  const claude = await connectClaude(page, request);
  try {
    const list = await claude.call("list_work_tasks");
    expect(list.isError, list.text).toBe(false);
    const answer = JSON.parse(list.text) as { projects_left_out: string[]; this_week: { name: string }[] };
    expect(answer.projects_left_out).toEqual(["9009"]);
    expect(answer.this_week.map((t) => t.name)).toContain("Example sensor check");
  } finally {
    await claude.disconnect();
  }
});

test("when the token can't see the work workspace, the page says so", async ({ page, request }) => {
  await request.post(`${FAKE_ASANA_WORK}/__closed_workspace`);
  await page.goto("/work-asana");
  await expect(page.getByText("Asana won't show your tasks in the work workspace.")).toBeVisible();
});
