import { test } from "node:test";
import assert from "node:assert/strict";
import { attention, snapshot } from "../test-snapshot.ts";
import { blockedTask } from "./blocked-task.ts";

const task = (name: string, gid: string) => ({ name, url: `/tasks?task=${gid}` });

test("a blocked task makes a card offering help or a smaller step", () => {
  const card = blockedTask.propose(
    snapshot({ attention: attention({ blocked: [task("Write the example parser", "t1")] }) }),
  );
  assert.equal(
    card?.text,
    "Write the example parser is blocked. Ask someone for help, or split off a smaller first step?",
  );
  assert.equal(card?.why, "It is marked blocked in your tasks.");
  assert.deepEqual(card?.actionArgs, { href: "/tasks?task=t1" });
  assert.equal(card?.subject, "/tasks?task=t1");
});

test("more blocked tasks are counted in the why", () => {
  const blocked = [task("Example one", "t1"), task("Example two", "t2"), task("Example three", "t3")];
  assert.equal(
    blockedTask.propose(snapshot({ attention: attention({ blocked }) }))?.why,
    "It is marked blocked in your tasks, with 2 more tasks like it.",
  );
});

test("a task name's links and exclamation marks never reach the card", () => {
  const card = blockedTask.propose(
    snapshot({ attention: attention({ blocked: [task("Fix it now! see https://example.test/x", "t1")] }) }),
  );
  assert.equal(card?.text.startsWith("Fix it now see is blocked."), true);
});

test("nothing blocked stays quiet", () => {
  assert.equal(blockedTask.propose(snapshot({ attention: attention() })), null);
  assert.equal(blockedTask.propose(snapshot()), null);
});
