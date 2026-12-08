import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { ESLint } from "eslint";

// The lint rule `compass/read-only` (eslint.config.mjs): Compass suggests and the
// owner acts, so code under src/lib/compass may import reads but never a write.
// The files here are made up; the repository's real lint config checks them, with
// only this rule switched on (import/no-cycle cannot follow a file that is not on disk).

const root = path.resolve(import.meta.dirname, "../../..");
const eslint = new ESLint({ cwd: root, ruleFilter: ({ ruleId }) => ruleId === "compass/read-only" });

async function compassErrors(code: string, file = "src/lib/compass/signals/example.ts"): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return result.messages.map((m) => m.message);
}

test("a write operation from the portal is refused, however it is imported", async () => {
  const cases = [
    'import { logMeal } from "@/lib/portal/life";\nexport const act = logMeal;',
    'import { scheduleTask } from "../../portal/operations";\nexport const act = scheduleTask;',
    'import * as life from "@/lib/portal/life";\nexport const act = life;',
    'export { setNextStep } from "@/lib/portal/jobs-claude";',
    'export * from "@/lib/portal/jobs";',
    'export const act = () => import("@/lib/portal/life-calendar");',
  ];
  for (const code of cases) {
    const errors = await compassErrors(code);
    assert.equal(errors.length, 1, code);
    assert.match(errors[0], /Compass never writes/);
  }
});

test("a portal module not listed as a read counts as a write", async () => {
  const errors = await compassErrors(
    'import { brandNew } from "@/lib/portal/made-up-module";\nexport const x = brandNew;',
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /'brandNew'/);
});

test("Money is read-only: its writes are refused and its reads allowed", async () => {
  assert.equal(
    (await compassErrors('import { dismissAlert } from "@/lib/money/operations";\nexport const x = dismissAlert;'))
      .length,
    1,
  );
  assert.equal(
    (
      await compassErrors(
        'import { saveGoal, readMoney } from "@/lib/money/store";\nexport const x = [saveGoal, readMoney];',
      )
    ).length,
    1,
  );
  assert.deepEqual(
    await compassErrors('import { readMoney } from "@/lib/money/store";\nexport const x = readMoney;'),
    [],
  );
  assert.deepEqual(
    await compassErrors('import { moneyPrompts } from "@/lib/money/prompts";\nexport const x = moneyPrompts;'),
    [],
  );
});

test("reads, types and domain logic are allowed", async () => {
  const code = [
    'import { needsAttention } from "@/lib/portal/attention";',
    'import { applications } from "../../portal/jobs-claude";',
    'import type { Result } from "@/lib/portal/life";',
    'import { type OpResult } from "@/lib/portal/operations";',
    'import { deloadDue } from "@/lib/life/gym/deload";',
    'import { cooldown } from "./cooldown";',
    "export type R = Result | OpResult;",
    "export const x = [needsAttention, applications, deloadDue, cooldown];",
  ].join("\n");
  assert.deepEqual(await compassErrors(code), []);
});

test("the rule binds Compass only: pages still import writes for the owner's tap", async () => {
  const code = 'import { logMeal } from "@/lib/portal/life";\nexport const act = logMeal;';
  assert.deepEqual(await compassErrors(code, "src/app/life/example-actions.ts"), []);
});

test("Money is denied by default: engine, and any Money module not listed, counts as a write", async () => {
  const cases = [
    'import { runEngine } from "@/lib/money/engine";\nexport const x = runEngine;',
    'import { runEngine } from "../../money/engine";\nexport const x = runEngine;',
    'export const x = () => import("@/lib/money/engine");',
    'import { brandNew } from "@/lib/money/made-up-module";\nexport const x = brandNew;',
  ];
  for (const code of cases) {
    const errors = await compassErrors(code);
    assert.equal(errors.length, 1, code);
    assert.match(errors[0], /Compass never writes/);
  }
  assert.deepEqual(
    await compassErrors(
      'import { forecast } from "@/lib/money/forecast";\nimport { loadToday } from "@/lib/money/load";\nexport const x = [forecast, loadToday];',
    ),
    [],
  );
});
