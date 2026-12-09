import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openThenRun } from "./job-window.ts";

// Every scheduled Compass run opens its window before its first read: the database
// lets the job key read as the owner only for 5 minutes after one opens. A refused
// open runs nothing and answers a not-run result, never throwing.

const job = readFileSync(new URL("./job.ts", import.meta.url), "utf8");
const run = readFileSync(new URL("../compass/run.ts", import.meta.url), "utf8");

test("runAsCompassJob opens the window before it runs anything", () => {
  assert.match(job, /storage\.run\(key, \(\) => openThenRun\(\(\) => openWindow\(key\), fn, refused\)\)/);
  assert.match(job, /\.rpc\("compass_job_open"\)/);
});

test("a refused open makes runCompass answer a not-run result with the refusal's code", () => {
  assert.match(run, /\(code\): RunResult => \(\{ ran: false, code \}\),?\s*\);/);
});

test("Given an open that succeeds, When a run starts, Then the window opens before its first read", async () => {
  const order: string[] = [];
  const result = await openThenRun(
    async () => {
      order.push("open");
      return { data: true, error: null };
    },
    async () => {
      order.push("read");
      return { ran: true };
    },
    () => ({ ran: false }),
  );
  assert.deepEqual(order, ["open", "read"]);
  assert.deepEqual(result, { ran: true });
});

test("Given a key the database refuses, When a run starts, Then it reads nothing and answers NOT_REGISTERED", async () => {
  let read = false;
  const result = await openThenRun(
    async () => ({ data: null, error: { code: "42501", message: "refused" } }),
    async () => {
      read = true;
      return { ran: true, code: "" };
    },
    (code) => ({ ran: false, code }),
  );
  assert.equal(read, false);
  assert.deepEqual(result, { ran: false, code: "NOT_REGISTERED" });
});

test("Given 24 runs opened today, When another starts, Then it reads nothing and answers TOO_MANY", async () => {
  let read = false;
  const result = await openThenRun(
    async () => ({ data: false, error: null }),
    async () => {
      read = true;
      return { ran: true, code: "" };
    },
    (code) => ({ ran: false, code }),
  );
  assert.equal(read, false);
  assert.deepEqual(result, { ran: false, code: "TOO_MANY" });
});

test("Given the database fails some other way, When a run starts, Then it throws for the error report", async () => {
  await assert.rejects(
    openThenRun(
      async () => ({ data: null, error: { code: "08006", message: "down" } }),
      async () => 1,
      () => 0,
    ),
    /compass_job_open/,
  );
});
