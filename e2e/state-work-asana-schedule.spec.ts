import { expect, test, type Page } from "@playwright/test";
import { connectClaude } from "./connector";
import { FAKE_ASANA_WORK } from "./env";

// Blocking time on a work Asana task, against the made-up Asana
// (e2e/fake-asana-work.mjs). The block lives in Google Calendar, which the suite has
// no stand-in for, so these check what holds without it: Claude is offered the
// tools with the right hints, and both Claude and the page's Block time say to
// connect Google Calendar first, and change nothing in Asana. Each test puts the
// made-up Asana back as it started.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

test.afterEach(async ({ request }) => {
  await request.post(`${FAKE_ASANA_WORK}/__reset`);
});

/** An item's card, found by its name. */
const card = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

const writes = async (request: import("@playwright/test").APIRequestContext) => {
  const calls = (await (await request.get(`${FAKE_ASANA_WORK}/__calls`)).json()) as Record<string, number>;
  return Object.entries(calls)
    .filter(([key]) => !key.startsWith("GET"))
    .reduce((sum, [, n]) => sum + n, 0);
};

test("Claude can block time on work, and is told to connect Google Calendar first", async ({ page, request }) => {
  const claude = await connectClaude(page, request);
  try {
    const tools = await claude.tools();
    const annotations = (name: string) => tools.find((t) => t.name === name)?.annotations;
    expect(annotations("schedule_work_task")).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(annotations("move_work_block")).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(annotations("remove_work_block")).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(await claude.instructions()).toContain("schedule_work_task");

    await request.post(`${FAKE_ASANA_WORK}/__reset`);
    const before = await writes(request);
    const scheduled = await claude.call("schedule_work_task", {
      gid: "6001",
      date: "2026-12-10",
      start: "10:00",
      minutes: 90,
    });
    expect(scheduled.isError, scheduled.text).toBe(true);
    expect(scheduled.text).toContain("Connect Google Calendar");
    expect(await writes(request), "nothing changes in Asana").toBe(before);

    const badStart = await claude.call("schedule_work_task", {
      gid: "6001",
      date: "2026-12-10",
      start: "25:99",
      minutes: 60,
    });
    expect(badStart.isError).toBe(true);
  } finally {
    await claude.disconnect();
  }
});

test("Block time on a work task says to connect Google Calendar first", async ({ page }) => {
  await page.goto("/work-asana");
  const item = card(page, "Example sensor check");
  await item.getByText("Block time", { exact: true }).first().click();
  await item.getByLabel("Day to work on Example sensor check").fill("2026-12-10");
  await item.getByLabel("Start time for Example sensor check").fill("10:00");
  await item.getByRole("button", { name: "Block time" }).click();
  await expect(page.getByText("Connect Google Calendar on the Schedule page first.", { exact: false })).toBeVisible();
});
