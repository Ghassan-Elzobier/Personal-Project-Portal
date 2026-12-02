import { test } from "node:test";
import assert from "node:assert/strict";
import { practicePrompt, teachPrompt } from "./prompts.ts";

const unit = { name: "Example: tiled matrix multiply", taskGid: "4242" };

test("the teach prompt names the unit and its task", () => {
  assert.equal(teachPrompt(unit), 'Teach me "Example: tiled matrix multiply" with the portal tutor (task 4242).');
});

test("a unit's practice prompt names it, asks for practice with the tutor, mixed with earlier lessons", () => {
  const prompt = practicePrompt(unit);
  assert.match(prompt, /"Example: tiled matrix multiply"/);
  assert.match(prompt, /\(task 4242\)/);
  assert.match(prompt, /practice session with the portal tutor/);
  assert.match(prompt, /haven't seen/);
  assert.match(prompt, /mixed with earlier lessons/);
});

test("the practice prompt with no unit names no task and mixes every lesson", () => {
  const prompt = practicePrompt();
  assert.match(prompt, /practice session with the portal tutor/);
  assert.match(prompt, /mixed across my lessons/);
  assert.doesNotMatch(prompt, /task/);
});
