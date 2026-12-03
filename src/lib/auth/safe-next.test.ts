import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext } from "./safe-next.ts";

test("safeNext keeps same-site paths and drops everything else", () => {
  assert.equal(safeNext("/log?task=1"), "/log?task=1");
  assert.equal(safeNext("https://evil.example"), "/");
  assert.equal(safeNext("//evil.example"), "/");
  assert.equal(safeNext("/\\evil.example"), "/");
  assert.equal(safeNext(undefined), "/");
});

test("safeNext drops a path the browser would read as another site: tabs and newlines are removed before parsing", () => {
  for (const sneaky of ["/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/\t\\evil.example"])
    assert.equal(safeNext(sneaky), "/", JSON.stringify(sneaky));
  assert.equal(safeNext("/admin?tab=1#top"), "/admin?tab=1#top");
});

test("safeNext drops a path whose dot segments collapse into another site", () => {
  for (const sneaky of ["/..//evil.example", "/.//evil.example", "/a/../..//evil.example", "/%2e%2e//evil.example"])
    assert.equal(safeNext(sneaky), "/", sneaky);
  assert.equal(safeNext("/admin/../log?x=1"), "/log?x=1");
});
