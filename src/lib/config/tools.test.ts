import assert from "node:assert/strict";
import { test } from "node:test";
import { toolsFor } from "./tools.ts";
import { menuSections, type Section } from "./tools.ts";

test("the owner reaches Lessons from Work's More menu", () => {
  const learn = toolsFor("owner").find((t) => t.href === "/study/learn");
  assert.equal(learn?.title, "Lessons");
  assert.equal(learn?.space, "work");
  assert.equal(learn?.group, "more");
});

test("a mentor's nav has no link to the owner's lessons", () => {
  assert.ok(!toolsFor("mentor").some((t) => t.href.startsWith("/study/learn")));
});

test("Work's long More menu groups its links under Plan, Study, Work and Portal", () => {
  const work = toolsFor("owner").filter((t) => t.space !== "life" && t.key !== "today");
  const groups = menuSections(work);
  assert.deepEqual(
    groups.map((g) => g.title),
    ["Plan", "Study", "Work", "Portal"],
  );
  const plan = groups[0].links.map((t) => t.title);
  assert.ok(plan.includes("Schedule") && plan.includes("Tasks"));
  assert.deepEqual(
    groups.flatMap((g) => g.links).toSorted((a, b) => a.href.localeCompare(b.href)),
    work.toSorted((a, b) => a.href.localeCompare(b.href)),
  );
});

test("a More menu of eight links or fewer has no headings", () => {
  const life = toolsFor("owner")
    .filter((t) => t.space === "life")
    .slice(0, 8);
  assert.deepEqual(menuSections(life), [{ links: life }]);
});

test("a menu with a link outside every section stays one untitled list", () => {
  const links: { href: string; section?: Section }[] = [{ href: "/" }, ...toolsFor("owner").slice(0, 9)];
  assert.deepEqual(menuSections(links), [{ links }]);
});
