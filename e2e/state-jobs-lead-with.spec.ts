import { expect, test } from "@playwright/test";

// A role's pane names the few pieces of your work to lead with (#375), grouped by the
// work rather than by requirement. The ranking is unit-tested (src/lib/jobs/show.test.ts).
// This adds one piece of evidence for two skills and a made-up role asking for both,
// checks the list and what Copy puts on the clipboard, then passes on the role and
// removes the evidence, so the other suites see the data as before.
// Runs at the Pixel 7's 412 px (the state project, playwright.config.ts).

test.setTimeout(90_000);

const unique = (label: string) => `${label} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

const advert = (title: string) =>
  [
    `Role: ${title}`,
    "Employer: Example Ltd",
    "Location: London, UK",
    "About the role",
    "You will build real-time renderers for artists.",
    "Requirements",
    "- Strong C++ and Vulkan",
    "- Experience with Houdini",
  ].join("\n");

test("a role's pane says which work to lead with, and copies it without the portal's own links", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const work = unique("Example renderer");
  const link = "https://example.test/renderer";
  const title = unique("Graphics engineer");

  await page.goto("/jobs?view=skills");
  const evidence = page.getByRole("region", { name: "Evidence the plans cannot see" });
  for (const skill of ["C++", "Vulkan"]) {
    await evidence.getByLabel("Skill").selectOption({ label: skill });
    await evidence.getByLabel("Level").selectOption({ label: "Public" });
    await evidence.getByLabel("What the evidence is").fill(work);
    await evidence.getByLabel("Link").fill(link);
    await evidence.getByRole("button", { name: "Add", exact: true }).click();
    await expect(evidence.getByRole("listitem").filter({ hasText: skill }).filter({ hasText: work })).toBeVisible();
  }

  let rolePage: string | null = null;
  const pane = page.getByLabel(`Role: ${title}`, { exact: true });
  try {
    await page.goto("/jobs?view=sources");
    const byHand = page.getByRole("region", { name: "Add a role by hand" });
    await byHand.getByLabel("Job link or advert").fill(advert(title));
    await byHand.getByRole("button", { name: "Add from the advert" }).click();
    await expect(pane).toBeVisible();
    await expect(page).toHaveURL(/[?&]role=\d+/);
    rolePage = page.url();

    // Reload so the pane is read from the database, not from the add.
    await page.reload();
    const lead = pane.getByRole("region", { name: "Lead with" });
    await expect(lead).toBeVisible();
    const first = lead.getByRole("listitem").first();
    await expect(first).toContainText(work);
    await expect(first).toContainText("(Public)");
    await expect(first).toContainText(/C\+\+ and Vulkan|Vulkan and C\+\+/);
    await expect(first.getByRole("link", { name: work })).toHaveAttribute("href", link);

    await lead.getByRole("button", { name: "Copy" }).click();
    await expect(lead.getByRole("button", { name: "Copied" })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain(`${work} (Public): `);
    expect(copied).toContain(link);
    expect(copied, "no link inside the portal is copied").not.toMatch(/(^|\s)\//m);

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(sideways, "the page does not scroll sideways").toBe(false);
  } finally {
    // Put things back: pass on the role, then remove the evidence.
    if (rolePage) {
      await page.goto(rolePage);
      await pane.getByLabel("Stage").selectOption("passed");
      await page.reload();
      await expect(pane.getByLabel("Stage")).toHaveValue("passed");
    }
    await page.goto("/jobs?view=skills");
    const rows = page
      .getByRole("region", { name: "Evidence the plans cannot see" })
      .getByRole("listitem")
      .filter({ hasText: work });
    while ((await rows.count()) > 0) {
      const before = await rows.count();
      await rows.first().getByRole("button", { name: "Remove" }).click();
      await expect(rows).toHaveCount(before - 1);
    }
  }
});
