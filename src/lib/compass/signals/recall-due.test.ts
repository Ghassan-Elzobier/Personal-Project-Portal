import { test } from "node:test";
import assert from "node:assert/strict";
import { attention, snapshot, TODAY } from "../test-snapshot.ts";
import { recallDue } from "./recall-due.ts";

test("recall cards due today make a card with their count", () => {
  const card = recallDue.propose(snapshot({ attention: attention({ reviewsDue: 4 }) }));
  assert.equal(card?.text, "4 things are ready to recall. A few minutes on them now?");
  assert.deepEqual(card?.actionArgs, { href: "/study" });
  assert.equal(card?.expiresAt, "2026-11-17");
  assert.equal(card?.subject, TODAY);
});

test("one card reads in the singular", () => {
  assert.match(recallDue.propose(snapshot({ attention: attention({ reviewsDue: 1 }) }))!.text, /^1 thing is ready/);
});

test("nothing due, or no attention read, stays quiet", () => {
  assert.equal(recallDue.propose(snapshot({ attention: attention({ reviewsDue: 0 }) })), null);
  assert.equal(recallDue.propose(snapshot()), null);
});
