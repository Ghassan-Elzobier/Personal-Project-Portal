import { expect, test } from "@playwright/test";

// Who you know at an employer is noted once, in a role's pane, and saves when you
// leave the field. After a reload it is still there, every role at that employer
// shows "You know someone" in the Roles list, and a saved role there suggests asking
// them about a referral before applying. The role and the contact are made up; the
// test ends by clearing the note and passing on the role, so the other suites'
// screenshots see Example Ltd as they did.

test.describe.configure({ mode: "serial" });
test.setTimeout(60_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

test("a contact at an employer is saved at once and after a reload, marks its roles and suggests asking for a referral", async ({
  page,
}) => {
  const title = unique("Graphics engineer");
  await page.goto("/jobs?view=sources");
  const byHand = page.getByRole("region", { name: "Add a role by hand" });
  await byHand.getByLabel("Role title").fill(title);
  await byHand.getByLabel("Employer").fill("Example Ltd");
  await byHand.getByRole("button", { name: "Add role" }).click();
  const pane = page.getByLabel(`Role: ${title}`);
  await expect(pane).toBeVisible();
  const roleUrl = page.url();

  const contact = pane.getByLabel("Who you know at Example Ltd");
  const suggestion = pane.getByRole("button", { name: /^Suggested: / });
  await expect(contact).toHaveValue("");
  await expect(suggestion).toContainText("Apply");

  // Note the contact; leaving the field saves it, and the suggestion changes at once.
  await contact.fill("Sam from uni");
  await contact.blur();
  await expect(suggestion).toContainText("Ask Sam from uni about a referral");

  // After a reload the note is still there, and the saved role still suggests asking.
  await page.reload();
  await expect(pane).toBeVisible();
  await expect(pane.getByLabel("Who you know at Example Ltd")).toHaveValue("Sam from uni");
  await expect(suggestion).toContainText(/Ask Sam from uni about a referral, by /);

  // The role's row in the Roles list says you know someone there.
  await page.goto("/jobs?view=roles&where=all");
  const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: title }) });
  await expect(row).toContainText("You know someone");

  // Put everything back: clear the note, then pass on the role.
  await page.goto(roleUrl);
  await expect(pane).toBeVisible();
  await pane.getByLabel("Who you know at Example Ltd").fill("");
  await pane.getByLabel("Who you know at Example Ltd").blur();
  await expect(suggestion).toContainText("Apply");
  await expect(suggestion).not.toContainText("referral");
  await page.reload();
  await expect(pane.getByLabel("Who you know at Example Ltd")).toHaveValue("");
  await pane.getByLabel("Stage").selectOption("passed");
  await expect(suggestion).toHaveCount(0);
  await page.goto("/jobs?view=roles&where=all");
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
});
