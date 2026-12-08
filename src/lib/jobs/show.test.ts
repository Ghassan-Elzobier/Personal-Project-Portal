import { test } from "node:test";
import assert from "node:assert/strict";
import type { EvidenceItem, RequirementView, SkillStatus } from "./match.ts";
import { leadText, leadWith } from "./show.ts";

// Made-up standings and work: the repository is public.
const harness: EvidenceItem = { level: 3, label: "Example renderer harness", href: "/study/lab/r-harness" };
const notes: EvidenceItem = { level: 2, label: "Example ray tracer", href: "https://example.test/tracer" };
const chapter: EvidenceItem = { level: 1, label: "Example book chapter", href: null };

const view = (
  name: string,
  evidence: EvidenceItem[],
  level: RequirementView["level"] = "required",
  status: SkillStatus = evidence.some((e) => e.level >= 2) ? "evidenced" : "missing",
): RequirementView => ({
  skill: name.toLowerCase(),
  name,
  level,
  quote: name,
  status,
  orElse: [],
  standing: {
    key: name.toLowerCase(),
    name,
    level: Math.max(0, ...evidence.map((e) => e.level)),
    status,
    evidence: [...evidence].sort((a, b) => b.level - a.level),
    next: null,
    nearName: null,
  },
});

test("the work covering the most must-haves leads, with the skills it covers, and the list stops at three", () => {
  const extra = (label: string): EvidenceItem => ({ level: 4, label, href: `https://example.test/${label}` });
  const fit = {
    must: [
      view("Vulkan", [harness]),
      view("Shaders", [harness]),
      view("GLSL", [harness]),
      view("C++", [notes, extra("a")]),
      view("Python", [extra("b")]),
      view("Rust", [extra("c")]),
    ],
    soft: [],
  };
  const leads = leadWith(fit);
  assert.equal(leads.length, 3);
  assert.equal(leads[0].label, harness.label);
  assert.deepEqual(leads[0].must, ["Vulkan", "Shaders", "GLSL"]);
  // Ties on must-haves go to the higher level: the Public items before the Practised one.
  assert.ok(leads.slice(1).every((l) => l.level === 4));
});

test("nothing evidenced gives an empty list", () => {
  const fit = {
    must: [view("Vulkan", [chapter]), view("CUDA", [])],
    soft: [view("Houdini", [], "preferred")],
  };
  assert.deepEqual(leadWith(fit), []);
});

test("the same label and link is listed once, with must-haves and also-wanted kept apart", () => {
  const fit = {
    must: [view("Vulkan", [harness]), view("Shaders", [harness])],
    soft: [view("Compute shaders", [harness], "preferred"), view("Vulkan", [harness], "responsibility")],
  };
  const leads = leadWith(fit);
  assert.equal(leads.length, 1);
  assert.deepEqual(leads[0].must, ["Vulkan", "Shaders"]);
  assert.deepEqual(leads[0].soft, ["Compute shaders"]);
  const keys = leads.map((l) => `${l.label}|${l.href}`);
  assert.equal(new Set(keys).size, keys.length);
});

test("a chapter only read is not offered, even under a skill you can show", () => {
  const leads = leadWith({ must: [view("Vulkan", [harness, chapter])], soft: [] });
  assert.deepEqual(
    leads.map((l) => l.label),
    [harness.label],
  );
});

test("the copied text keeps public links and leaves out the portal's own", () => {
  const leads = leadWith({ must: [view("Vulkan", [harness]), view("C++", [notes])], soft: [] });
  const text = leadText(leads, (level) => `level ${level}`);
  assert.equal(
    text,
    "Example renderer harness (level 3): Vulkan\nExample ray tracer (level 2): C++ https://example.test/tracer",
  );
  assert.ok(!/(^|\s)\//.test(text));
});
