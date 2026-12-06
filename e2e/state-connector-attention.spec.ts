import { expect, test, type Page } from "@playwright/test";
import { connectClaude } from "./connector";
import { FIXED_NOW } from "./env";

// Claude's get_today carries Today's Needs attention list, in the same words. A
// made-up client milestone due on the pinned today is added through Claude's tools,
// read back through get_today and seen on Today, then the client is deleted again,
// which takes its project and milestone with it. Today shows Needs attention only
// once there is work in the plan, so the test adds a task of its own and deletes it.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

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

type Line = { text: string; page?: string; urgent: boolean };

test("a client milestone due today is in get_today's needs_attention with the same words as Today", async ({
  page,
  request,
}) => {
  const client = unique("Example Client");
  const project = unique("Example glossary");
  const milestone = unique("Example first version");
  const task = unique("Example task");
  const today = FIXED_NOW.slice(0, 10);
  const claude = await connectClaude(page, request);
  let clientGid = "";
  try {
    await addTask(page, task);
    const added = await claude.call("add_client", { name: client });
    expect(added.isError, added.text).toBe(false);
    clientGid = (JSON.parse(added.text) as { added: { client_gid: string } }).added.client_gid;
    const proj = await claude.call("add_client_project", { client_gid: clientGid, title: project });
    expect(proj.isError, proj.text).toBe(false);
    const projectGid = (JSON.parse(proj.text) as { added: { project_gid: string } }).added.project_gid;
    const ms = await claude.call("add_client_milestone", { project_gid: projectGid, title: milestone, due_on: today });
    expect(ms.isError, ms.text).toBe(false);

    const text = `Client: ${milestone}, ${project}, due today.`;
    const start = await claude.call("get_today");
    expect(start.isError, start.text).toBe(false);
    const lines = (JSON.parse(start.text) as { needs_attention: Line[] }).needs_attention;
    const line = lines.find((l) => l.text === text);
    expect(line, "get_today names the milestone").toBeTruthy();
    expect(line?.urgent).toBe(false);
    expect(new URL(line?.page ?? "").pathname).toBe("/clients");

    await page.goto("/");
    const attention = page.getByRole("region", { name: "Needs attention" });
    await expect(attention.getByRole("link", { name: text, exact: true })).toBeVisible();
    // Today and get_today list the same lines in the same order.
    await expect(attention.getByRole("listitem")).toHaveText(lines.map((l) => l.text));
  } finally {
    if (clientGid) {
      const removed = await claude.call("remove_client_record", { kind: "client", gid: clientGid });
      expect(removed.isError, removed.text).toBe(false);
    }
    await deleteTask(page, task);
    await claude.disconnect();
  }
});
