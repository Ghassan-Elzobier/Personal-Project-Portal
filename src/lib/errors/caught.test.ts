import { test } from "node:test";
import assert from "node:assert/strict";
import { reportQuietly, worthReporting } from "./caught.ts";

// Stand-ins shaped like the domains' expected errors (life/store, money/store,
// tasks/tracker, calendar/google), which sit behind server-only and cannot be
// imported here. Each catch-all passes its own real classes.
class LifeError extends Error {}
class MoneyStoreError extends Error {}
class AsanaError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
class GoogleError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
const EXPECTED = [LifeError, MoneyStoreError, AsanaError, GoogleError];

test("a bug in the code is worth reporting: a TypeError, a plain Error, anything thrown", () => {
  assert.equal(worthReporting(new TypeError("Cannot read properties of undefined (reading 'opened')"), EXPECTED), true);
  assert.equal(worthReporting(new Error("Pack dates out of order"), EXPECTED), true);
  assert.equal(worthReporting("a thrown string", EXPECTED), true);
  assert.equal(worthReporting(new RangeError("Invalid time value")), true);
});

test("a domain's own expected errors and a Life: message are not reported", () => {
  assert.equal(worthReporting(new LifeError("Only the owner can use Life."), EXPECTED), false);
  assert.equal(worthReporting(new MoneyStoreError("Only the owner can use Money."), EXPECTED), false);
  assert.equal(worthReporting(new AsanaError("That is not a task id.", 400), EXPECTED), false);
  assert.equal(worthReporting(new GoogleError("Google said no.", 401), EXPECTED), false);
  assert.equal(worthReporting(new Error("Life: That meal is not in the plan.")), false);
});

test("an expected class only counts where the catch-all names it", () => {
  assert.equal(worthReporting(new MoneyStoreError("Only the owner can use Money."), [LifeError]), true);
});

test("the report goes to later, so the reply does not wait on it", async () => {
  let sent = 0;
  const queued: (() => Promise<void>)[] = [];
  reportQuietly(
    async () => void sent++,
    (task) => void queued.push(task),
  );
  assert.equal(sent, 0);
  assert.equal(queued.length, 1);
  await queued[0]!();
  assert.equal(sent, 1);
});

test("reporting never throws, even when the report call rejects or later cannot take it", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const queued: (() => Promise<void>)[] = [];
  assert.doesNotThrow(() =>
    reportQuietly(
      () => Promise.reject(new Error("record_error failed")),
      (task) => void queued.push(task),
    ),
  );
  await assert.doesNotReject(queued[0]!());

  let ran = false;
  assert.doesNotThrow(() =>
    reportQuietly(
      async () => {
        ran = true;
        throw new Error("record_error failed");
      },
      () => {
        throw new Error("after() outside a request");
      },
    ),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ran, true);
  assert.equal(logged.mock.callCount(), 2);
});
