import { expect, test } from "@playwright/test";

// A role in progress with no dated step is offered its stage's usual one under Next
// action. Nothing is filled in until it is tapped; one tap saves the step and its
// date, which clears the role from Needs a next step at once and after a reload. The
// role is made up and added by hand; it can't be deleted, so the test ends by passing
// on it, which takes it out of everything in progress.

test.describe.configure({ mode: "serial" });
test.setTimeout(60_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

test("an application is offered a dated follow-up, and one tap sets it at once and after a reload", async ({
  page,
}) => {
  const title = unique("Rendering engineer");
  await page.goto("/jobs?view=sources");
  const byHand = page.getByRole("region", { name: "Add a role by hand" });
  await byHand.getByLabel("Role title").fill(title);
  await byHand.getByLabel("Employer").fill("Example Ltd");
  await byHand.getByRole("button", { name: "Add role" }).click();
  const pane = page.getByLabel(`Role: ${title}`);
  await expect(pane).toBeVisible();

  const needs = page.getByRole("region", { name: "Needs a next step" });
  const asked = needs.getByRole("listitem").filter({ hasText: title });
  const suggestion = pane.getByRole("button", { name: /^Suggested: / });

  // Saved, with no step: offered "Apply", and nothing is filled in by itself.
  await expect(suggestion).toContainText("Apply");
  await expect(pane.getByLabel("Next action")).toHaveValue("");

  // Applied: offered a follow-up instead, and the role still needs a next step until it is tapped.
  await pane.getByLabel("Stage").selectOption("applied");
  await expect(asked).toContainText("Applied");
  await expect(suggestion).toContainText("Follow up if no reply");
  await expect(pane.getByLabel("Next action")).toHaveValue("");

  // One tap fills in the step and its date, and the role leaves Needs a next step.
  await suggestion.click();
  await expect(pane.getByLabel("Next action")).toHaveValue("Follow up if no reply");
  await expect(pane.getByLabel("By", { exact: true })).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(suggestion).toHaveCount(0);
  await expect(needs.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);

  // After a reload it is still set, and a role with a dated step is offered nothing.
  await page.reload();
  await expect(pane).toBeVisible();
  await expect(pane.getByLabel("Next action")).toHaveValue("Follow up if no reply");
  await expect(pane.getByLabel("By", { exact: true })).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(suggestion).toHaveCount(0);
  await expect(needs.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);

  // Back out of everything in progress: pass on the role.
  await pane.getByLabel("Stage").selectOption("passed");
  await expect(suggestion).toHaveCount(0);
  await page.goto("/jobs?view=applications");
  await expect(
    page.getByRole("region", { name: "Next actions" }).getByRole("link", { name: new RegExp(title) }),
  ).toHaveCount(0);
});
