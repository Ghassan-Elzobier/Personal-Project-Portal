import { expect, test, type APIRequestContext } from "@playwright/test";
import { FAKE_ASANA_WORK } from "./env";

// What opening Work Asana costs in calls to the work Asana (e2e/fake-asana-work.mjs
// counts them). The default view never reads a project's tasks: only the timeline
// shows colleagues' milestones. The portfolio is read once per visit, and the
// timeline reads each allowed project's tasks once. Each test puts the made-up
// Asana back as it started.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

test.afterEach(async ({ request }) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
});

async function calls(request: APIRequestContext): Promise<Record<string, number>> {
  const res = await request.get(`${FAKE_ASANA_WORK}/__calls`);
  expect(res.ok()).toBe(true);
  return (await res.json()) as Record<string, number>;
}

const projectReads = (counted: Record<string, number>) =>
  Object.entries(counted).filter(([key]) => key.startsWith("GET /tasks?project="));

test("by due day reads no project's tasks and the portfolio once", async ({ page, request }) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
  await page.goto("/work-asana");
  await expect(page.getByRole("heading", { name: "Example sensor check", exact: true })).toBeVisible();

  const counted = await calls(request);
  expect(projectReads(counted)).toEqual([]);
  expect(counted["GET /portfolios/9500"] ?? 0).toBeLessThanOrEqual(1);
  expect(counted["GET /portfolios/9500/items"] ?? 0).toBeLessThanOrEqual(1);
});

test("the timeline still shows a colleague's milestone, reading each project's tasks and the portfolio once", async ({
  page,
  request,
}) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
  await page.goto("/work-asana?view=timeline");
  const lane = page.getByRole("region", { name: "Example Product", exact: true });
  await expect(lane.getByText("Example team launch (a colleague's)", { exact: true })).toBeVisible();

  const counted = await calls(request);
  const reads = projectReads(counted);
  expect(reads.map(([key]) => key)).toContain("GET /tasks?project=9001");
  for (const [key, n] of reads) expect(n, key).toBe(1);
  expect(counted["GET /portfolios/9500"] ?? 0).toBeLessThanOrEqual(1);
  expect(counted["GET /portfolios/9500/items"] ?? 0).toBeLessThanOrEqual(1);
});

test("the timeline asks Asana who the token belongs to once, and checks each project once", async ({
  page,
  request,
}) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
  await page.goto("/work-asana?view=timeline");
  const lane = page.getByRole("region", { name: "Example Product", exact: true });
  await expect(lane.getByText("Example team launch (a colleague's)", { exact: true })).toBeVisible();

  const counted = await calls(request);
  expect(counted["GET /users/me"]).toBe(1);
  const projects = Object.entries(counted).filter(([key]) => /^GET \/projects\/\d+$/.test(key));
  expect(projects.map(([key]) => key)).toContain("GET /projects/9001");
  for (const [key, n] of projects) expect(n, key).toBeLessThanOrEqual(1);
});
