import { expect, test, type Page } from "@playwright/test";
import { connectClaude } from "./connector";

// Claude can change a study task the way the Tasks page does (due day, stage, name,
// notes, evidence) without logging made-up hours or posting a session comment.
// The test makes its own task through the connector and deletes it on the Tasks page.

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

type Listed = { gid: string; name: string; stage: string | null; due_on: string | null; hours_logged: number };

async function deleteTask(page: Page, gid: string, name: string) {
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(`/tasks?project=pmpp&task=${gid}`);
  const remove = page.getByRole("button", { name: "Delete task" });
  if ((await remove.count()) === 0) return;
  await remove.click();
  await expect(page.getByRole("link", { name })).toHaveCount(0);
}

test("update_task moves a task's due day and marks it blocked, says what changed, and logs no hours", async ({
  page,
  request,
}) => {
  const name = unique("Example chapter recap");
  const claude = await connectClaude(page, request);
  let gid = "";
  try {
    const created = await claude.call("create_task", { project: "pmpp", name, due_on: "2026-11-18" });
    expect(created.isError, created.text).toBe(false);
    gid = (JSON.parse(created.text) as { created: { gid: string } }).created.gid;
    expect(gid).toMatch(/^\d+$/);

    const listed = async (): Promise<Listed | undefined> => {
      const answer = await claude.call("list_tasks", { project: "pmpp" });
      expect(answer.isError, answer.text).toBe(false);
      return (JSON.parse(answer.text) as { tasks: Listed[] }).tasks.find((t) => t.gid === gid);
    };
    const before = await listed();
    expect(before).toMatchObject({ due_on: "2026-11-18" });

    const updated = await claude.call("update_task", { task_gid: gid, due_on: "2026-11-20", stage: "Blocked" });
    expect(updated.isError, updated.text).toBe(false);
    expect(JSON.parse(updated.text)).toMatchObject({
      updated: {
        gid,
        name,
        changed: {
          due_on: { from: "2026-11-18", to: "2026-11-20" },
          stage: { from: before!.stage, to: "Blocked" },
        },
      },
    });

    const after = await listed();
    expect(after).toMatchObject({ due_on: "2026-11-20", stage: "Blocked", hours_logged: before!.hours_logged });

    // The Tasks page shows the same change.
    await page.goto(`/tasks?project=pmpp&task=${gid}`);
    await expect(page.getByRole("link", { name }).first()).toBeVisible();
  } finally {
    await claude.disconnect();
    if (gid) await deleteTask(page, gid, name);
  }
});

test("update_task with nothing to change, or a stage that doesn't exist, says what it takes", async ({
  page,
  request,
}) => {
  const claude = await connectClaude(page, request);
  try {
    const tools = await claude.tools();
    const tool = tools.find((t) => t.name === "update_task");
    expect(tool, "update_task is listed").toBeDefined();
    expect(tool!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: true });

    const empty = await claude.call("update_task", { task_gid: "1" });
    expect(empty.isError).toBe(true);
    for (const field of ["due_on", "stage", "name", "notes", "evidence"]) expect(empty.text).toContain(field);

    const later = await claude.call("update_task", { task_gid: "1", stage: "Later" });
    expect(later.isError).toBe(true);
    expect(later.text).toMatch(/^stage must be one of .*"Blocked".*, not the text "Later"\./);
  } finally {
    await claude.disconnect();
  }
});
