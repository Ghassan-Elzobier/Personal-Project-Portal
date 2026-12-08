// Runs Compass's evals (scenarios.ts): `npm run compass:eval`, and in CI as part of
// `npm test`. Each made-up day goes through what a scheduled run does between reading
// and storing (collectCandidates, then composeCards) with the real request code, against
// the fake Claude API (e2e/fake-claude.mjs, started here on its own port). Nothing
// reaches the real API or the database: the month's spend is the scenario's, and the
// records stay in memory.

import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { askJsonUsage } from "../../src/lib/ai/messages.ts";
import { cardRoom, collectCandidates } from "../../src/lib/compass/collect.ts";
import { composeCards, type SpendRecord } from "../../src/lib/compass/compose.ts";
import { CARD_ACTIONS } from "../../src/lib/compass/types.ts";
import { cardProblem } from "../../src/lib/compass/wording.ts";
import { SCENARIOS, type CardMatch } from "./scenarios.ts";

const PORT = 3297;
const KEY = "eval-made-up-key";
const BASE = `http://localhost:${PORT}`;
let fake: ChildProcess;

before(async () => {
  fake = spawn(process.execPath, [fileURLToPath(new URL("../fake-claude.mjs", import.meta.url))], {
    env: { ...process.env, FAKE_CLAUDE_PORT: String(PORT), ANTHROPIC_API_KEY: KEY },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    const up = await fetch(`${BASE}/health`).then(
      (r) => r.ok,
      () => false,
    );
    if (up) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("The fake Claude API did not start.");
});

after(() => {
  fake?.kill();
});

const matches = (m: CardMatch, c: { signalId: string; text: string; why: string }) =>
  (m.signal === undefined || m.signal === c.signalId) &&
  (m.text === undefined || m.text.test(c.text)) &&
  (m.why === undefined || m.why.test(c.why));

for (const s of SCENARIOS)
  test(s.name, async () => {
    const known = s.known ?? [];
    const requests: unknown[] = [];
    const records: SpendRecord[] = [];
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)));
      return fetch(url, init);
    }) as typeof fetch;

    const got = await composeCards(
      { snapshot: s.snapshot, candidates: collectCandidates(s.snapshot, known), known, room: cardRoom(known) },
      {
        ask: (ask) => askJsonUsage(ask, { key: KEY, base: BASE }, fetcher),
        spent: async () => s.spent ?? 0,
        record: async (r) => {
          records.push(r);
        },
      },
    );

    assert.equal(got.by, s.by, `stored ${got.by}'s cards (${got.why ?? "used"})`);
    assert.equal(requests.length, s.calls, "requests to the API");
    assert.equal(records.length, s.calls, "every call's spend is recorded");
    for (const r of requests) assert.ok(!("tools" in (r as object)), "no tools are offered");

    assert.equal(got.cards.length, s.expected.length, `stored: ${got.cards.map((c) => c.signalId).join(", ")}`);
    s.expected.forEach((m, i) =>
      assert.ok(
        matches(m, got.cards[i]),
        `card ${i + 1} should be ${m.signal ?? ""} ${m.text ?? ""}: got ${got.cards[i].signalId} "${got.cards[i].text}"`,
      ),
    );
    for (const c of got.cards) {
      for (const m of s.forbidden) assert.ok(!matches(m, c), `forbidden card stored: ${c.signalId} "${c.text}"`);
      assert.equal(cardProblem(c), null);
      assert.ok(CARD_ACTIONS.includes(c.actionOp), `action ${c.actionOp}`);
      const href = c.actionArgs.href;
      if (href !== undefined) assert.match(String(href), /^\/(?!\/)/, "opens a page in the portal");
    }
  });
