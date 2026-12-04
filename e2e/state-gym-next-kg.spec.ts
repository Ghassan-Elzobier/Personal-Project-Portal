import { expect, test, type Page } from "@playwright/test";

// After a set comes out harder than planned, the next set of that lift suggests a
// lighter weight and says why; a set ticked as planned changes nothing. The test
// reads the first lift from the page (it names no exercise), ticks its first set
// as a lifter would, and takes the tick off again at the end.

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const firstCard = (page: Page) =>
  page
    .locator("article")
    .filter({ has: page.getByRole("heading", { level: 3 }) })
    .first();
const weight = (page: Page, set: number) =>
  firstCard(page).getByRole("textbox", { name: new RegExp(`in kg, set ${set} `) });
const tank = (page: Page, set: number) => firstCard(page).getByLabel(`Reps left in the tank, set ${set}`);
const reason = (page: Page) => firstCard(page).getByText(/^(Harder|Easier) than planned: /);

/** Ticks or unticks a set and waits for the save to land. */
async function tap(page: Page, name: string) {
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && "next-action" in r.request().headers());
  await firstCard(page).getByRole("button", { name, exact: true }).click();
  await saved;
}

test("a first set harder than planned lightens the second, with the reason, and one as planned does not", async ({
  page,
}) => {
  await page.goto("/life/gym");
  const plan =
    (await firstCard(page)
      .getByText(/stop with \d in the tank/)
      .textContent()) ?? "";
  const planned = Number(/stop with (\d) in the tank/.exec(plan)?.[1]);
  expect(planned, "the first lift asks for reps in reserve").toBeGreaterThan(0);

  try {
    // As planned: the second set takes the weight it would have anyway.
    await weight(page, 1).fill("60");
    await tank(page, 1).selectOption(String(planned));
    await tap(page, "Done set 1");
    const asPlanned = Number(await weight(page, 2).inputValue());
    expect(asPlanned).toBeGreaterThan(0);
    await expect(reason(page)).toHaveCount(0);
    await tap(page, "Undo set 1");

    // Harder: two fewer in the tank than planned (or none left), and the second set is lighter.
    await tank(page, 1).selectOption(String(Math.max(0, planned - 2)));
    await tap(page, "Done set 1");
    await expect.poll(async () => Number(await weight(page, 2).inputValue())).toBeLessThan(asPlanned);
    await expect(reason(page)).toHaveText(/^Harder than planned: [\d.]+ kg off$/);
    await expect(reason(page)).toBeVisible();

    // The same after a reload: it is worked out from what is logged.
    await page.reload();
    await expect.poll(async () => Number(await weight(page, 2).inputValue())).toBeLessThan(asPlanned);
    await expect(reason(page)).toBeVisible();
  } finally {
    // Back as it was.
    const undo = firstCard(page).getByRole("button", { name: "Undo set 1", exact: true });
    if (await undo.count()) await tap(page, "Undo set 1");
  }
  await page.reload();
  await expect(firstCard(page).getByRole("button", { name: "Done set 1", exact: true })).toBeVisible();
});
