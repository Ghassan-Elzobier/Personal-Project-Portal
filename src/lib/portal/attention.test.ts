import { test } from "node:test";
import assert from "node:assert/strict";
import { needsAttention, reviewsDueBy, type AttentionInput } from "./attention.ts";

// Monday 16 November 2026, made up.
const DATE = "2026-11-16";

function input(over: Partial<AttentionInput> = {}): AttentionInput {
  return {
    date: DATE,
    problems: [],
    projects: [],
    calendar: null,
    blocked: [],
    reviewsDue: 0,
    jobs: null,
    milestones: [],
    work: [],
    ...over,
  };
}

test("nothing to show gives no lines", () => {
  assert.deepEqual(needsAttention(input()), []);
});

test("a late client milestone gives a coral line linking to Clients", () => {
  const items = needsAttention(
    input({ milestones: [{ project: "Example site", milestone: { title: "Wireframes", dueOn: "2026-11-12" } }] }),
  );
  assert.deepEqual(items, [
    { text: "Client: Wireframes, Example site, overdue since 12 Nov.", href: "/clients", tone: "coral" },
  ]);
});

test("a client milestone due today gives a sand line", () => {
  const [item] = needsAttention(
    input({ milestones: [{ project: "Example site", milestone: { title: "Launch", dueOn: DATE } }] }),
  );
  assert.equal(item.text, "Client: Launch, Example site, due today.");
  assert.equal(item.tone, "sand");
});

test("a work task due tomorrow gives a sand line linking to Work Asana", () => {
  const items = needsAttention(input({ work: [{ name: "Example report", dueOn: "2026-11-17" }] }));
  assert.deepEqual(items, [{ text: "Work: Example report, due tomorrow.", href: "/work-asana", tone: "sand" }]);
});

test("four due work tasks give three lines and one more", () => {
  const work = ["A", "B", "C", "D"].map((name) => ({ name: `Task ${name}`, dueOn: DATE }));
  const items = needsAttention(input({ work }));
  assert.deepEqual(
    items.map((i) => i.text),
    ["Work: Task A, due today.", "Work: Task B, due today.", "Work: Task C, due today.", "And 1 more work task due."],
  );
  assert.equal(items[3].tone, "sand");
});

test("the count is coral when a counted work task is late", () => {
  const work = [DATE, DATE, DATE, "2026-11-10", DATE].map((dueOn, i) => ({ name: `Task ${i}`, dueOn }));
  const last = needsAttention(input({ work })).at(-1)!;
  assert.equal(last.text, "And 2 more work tasks due.");
  assert.equal(last.tone, "coral");
});

test("job next steps due by today show, late ones coral, and roles with no next step get one quiet line", () => {
  const items = needsAttention(
    input({
      jobs: {
        actions: [
          { gid: "1", company: "Example Ltd", next_action: "Send the form", next_action_on: "2026-11-15" },
          { gid: "2", company: "Sample Co", next_action: "Call back", next_action_on: DATE },
          { gid: "3", company: "Later Ltd", next_action: "Follow up", next_action_on: "2026-11-20" },
        ],
        unplanned: 2,
      },
    }),
  );
  assert.deepEqual(items, [
    { text: "Job hunt: Send the form, Example Ltd.", href: "/jobs?view=applications&role=1", tone: "coral" },
    { text: "Job hunt: Call back, Sample Co.", href: "/jobs?view=applications&role=2", tone: "sand" },
    { text: "Job hunt: 2 roles have no next step.", href: "/jobs?view=applications", tone: "aqua" },
  ]);
});

test("the Sunday update nudge waits for Saturday", () => {
  const projects = [
    {
      title: "PMPP",
      open: { ok: true as const, value: [] },
      posted: { ok: true as const, value: false },
      finished: { ok: true as const, value: [] },
    },
  ];
  assert.deepEqual(needsAttention(input({ projects })), []);
  assert.deepEqual(needsAttention(input({ projects, date: "2026-11-21" })), [
    { text: "Sunday update not posted yet for PMPP.", href: "/week", tone: "sand" },
  ]);
});

test("the lines keep Today's order: problems, unreadable projects, blocked, recalls, jobs, clients, work, evidence", () => {
  const items = needsAttention(
    input({
      problems: ["A setting is missing."],
      projects: [
        {
          title: "Axler",
          open: { ok: false, error: "Could not read." },
          posted: { ok: false, error: "x" },
          finished: { ok: true, value: [{ gid: "9", custom_fields: [] }] },
        },
      ],
      blocked: [{ name: "Stuck task", url: "/tasks?task=5" }],
      reviewsDue: 1,
      jobs: {
        actions: [{ gid: "1", company: "Example Ltd", next_action: "Reply", next_action_on: DATE }],
        unplanned: 0,
      },
      milestones: [{ project: "Example site", milestone: { title: "Draft", dueOn: DATE } }],
      work: [{ name: "Example report", dueOn: DATE }],
    }),
  );
  assert.deepEqual(
    items.map((i) => i.text),
    [
      "A setting is missing.",
      "Axler: Could not read.",
      "Blocked: Stuck task. Ask for help or split it.",
      "1 thing to recall today. Short and worth doing first.",
      "Job hunt: Reply, Example Ltd.",
      "Client: Draft, Example site, due today.",
      "Work: Example report, due today.",
      "A task you finished this week has no evidence link. Mentors click Evidence to check the work.",
    ],
  );
});

test("recall cards count when due today or earlier", () => {
  const reviews = [{ due_on: "2026-11-10" }, { due_on: DATE }, { due_on: "2026-11-17" }, { due_on: null }];
  assert.equal(reviewsDueBy(reviews, DATE), 2);
});
