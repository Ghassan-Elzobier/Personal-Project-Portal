import { test } from "node:test";
import assert from "node:assert/strict";
import { nextFresh } from "./next-step.ts";

// Made-up roles, in the board's priority order: the repository is public.
const role = (gid: string, fresh = true, visible = true) => ({ gid, fresh, visible });

test("from the first new role, the next is the one after it, with the others left", () => {
  const roles = [role("1"), role("2"), role("3")];
  const next = nextFresh(roles, "1");
  assert.equal(next?.role.gid, "2");
  assert.equal(next?.left, 2);
});

test("from the last new role, it wraps round to the first", () => {
  const roles = [role("1"), role("2"), role("3")];
  assert.equal(nextFresh(roles, "3")?.role.gid, "1");
});

test("roles not shown, closed or already marked are skipped", () => {
  // Closed and marked roles are not fresh (load.ts), so both arrive as fresh: false.
  const roles = [role("1"), role("hidden", true, false), role("marked", false), role("closed", false), role("2")];
  const next = nextFresh(roles, "1");
  assert.equal(next?.role.gid, "2");
  assert.equal(next?.left, 1);
});

test("the open role counts as decided once marked, and is never its own next", () => {
  const roles = [role("1", false), role("2"), role("3")];
  assert.deepEqual([nextFresh(roles, "1")?.role.gid, nextFresh(roles, "1")?.left], ["2", 2]);
  assert.equal(nextFresh([role("1")], "1"), null);
});

test("null when no other role is new", () => {
  assert.equal(nextFresh([role("1"), role("2", false), role("3", true, false)], "1"), null);
  assert.equal(nextFresh([], "1"), null);
});

test("a role opened from outside the list starts from the first new role", () => {
  assert.equal(nextFresh([role("1"), role("2")], "gone")?.role.gid, "1");
});
