import { test } from "node:test";
import assert from "node:assert/strict";
import { leftOutNote } from "./work.ts";

test("leftOutNote: nothing left out, nothing to say", () => {
  assert.equal(leftOutNote([]), null);
});

test("leftOutNote: one project is named by its gid, in quotes, with what to do", () => {
  const note = leftOutNote(["9009"]) ?? "";
  assert.match(note, /^Asana would not open project '9009', so it is left out\./);
  assert.match(note, /take it out of your portfolio or WORK_ASANA_PROJECTS\.$/);
});

test("leftOutNote: several projects are named together", () => {
  const note = leftOutNote(["9009", "9010"]) ?? "";
  assert.match(note, /^Asana would not open projects '9009', '9010', so they are left out\./);
  assert.match(note, /take them out of your portfolio or WORK_ASANA_PROJECTS\.$/);
});
