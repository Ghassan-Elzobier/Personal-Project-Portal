import { expect, test } from "@playwright/test";
import { connectClaude } from "./connector";

// "Where am I with my applications?" and "chase them on Friday" through Claude have
// to land where the role pane's own saves land: the step shows in Next actions at
// once and after a reload, and the role stops asking for a next step. Claude never
// sees the advert. The role is made up and added by hand; it can't be deleted, so the
// test ends by passing on it through Claude, which takes it out of everything in progress.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

type Applications = {
  needs_next_step: string[];
  applications: Record<string, unknown>[];
};

test("Claude lists an application with no next step, gives it a dated step that shows on Applications at once and after a reload, and passes on it", async ({
  page,
  request,
}) => {
  const title = unique("Graphics engineer");
  await page.goto("/jobs?view=sources");
  const byHand = page.getByRole("region", { name: "Add a role by hand" });
  await byHand.getByLabel("Role title").fill(title);
  await byHand.getByLabel("Employer").fill("Example Ltd");
  await byHand.getByRole("button", { name: "Add role" }).click();
  const pane = page.getByLabel(`Role: ${title}`);
  await expect(pane).toBeVisible();
  await pane.getByLabel("Stage").selectOption("applied");
  await expect(pane.getByLabel("Stage")).toHaveValue("applied");

  const claude = await connectClaude(page, request);
  let roleId = "";
  try {
    const read = async (): Promise<Applications> => {
      const answer = await claude.call("jobs_applications");
      expect(answer.isError, answer.text).toBe(false);
      return JSON.parse(answer.text) as Applications;
    };

    // Claude sees the role in progress, asking for a next step, and none of its advert.
    const before = await read();
    const role = before.applications.find((r) => r.title === title);
    expect(role, "the applied role is listed").toBeTruthy();
    roleId = String(role!.role_id);
    expect(role!.stage).toBe("applied");
    expect(before.needs_next_step).toContain(roleId);
    for (const r of before.applications) expect(Object.keys(r)).not.toContain("body");

    // A dated step comes back as saved.
    const set = await claude.call("jobs_set_next_step", {
      role_id: roleId,
      next_action: "Chase Example Ltd",
      next_action_on: "2026-11-20",
    });
    expect(set.isError, set.text).toBe(false);
    const saved = (JSON.parse(set.text) as { saved: Record<string, unknown> }).saved;
    expect(saved).toMatchObject({ next_action: "Chase Example Ltd", next_action_on: "2026-11-20", stage: "applied" });

    // The Applications tab shows it at once and after a reload, and Claude no longer asks for a step.
    await page.goto("/jobs?view=applications");
    const actions = page.getByRole("region", { name: "Next actions" });
    const step = actions.getByRole("link", { name: new RegExp(`Chase Example Ltd.*${title}`) });
    await expect(step).toBeVisible();
    await page.reload();
    await expect(step).toBeVisible();
    expect((await read()).needs_next_step).not.toContain(roleId);

    // An unknown role and an over-long action are refused, and say so.
    const unknown = await claude.call("jobs_set_next_step", {
      role_id: "999999999999",
      next_action: "x",
      next_action_on: null,
    });
    expect(unknown.isError).toBe(true);
    const long = await claude.call("jobs_set_next_step", {
      role_id: roleId,
      next_action: "x".repeat(301),
      next_action_on: null,
    });
    expect(long.isError).toBe(true);
  } finally {
    // Back out of everything in progress: pass on the role through Claude.
    if (roleId) {
      const passed = await claude.call("jobs_set_next_step", {
        role_id: roleId,
        next_action: "",
        next_action_on: null,
        stage: "passed",
      });
      expect(passed.isError, passed.text).toBe(false);
      const after = JSON.parse((await claude.call("jobs_applications")).text) as Applications;
      expect(after.applications.map((r) => r.role_id)).not.toContain(roleId);
    }
    await claude.disconnect();
  }
  await page.goto("/jobs?view=applications");
  await expect(
    page.getByRole("region", { name: "Next actions" }).getByRole("link", { name: new RegExp(title) }),
  ).toHaveCount(0);
});
