import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarAttention } from "./calendar-attention.ts";

test("a calendar that can't be read gets a coral line linking to Schedule", () => {
  const item = calendarAttention({ error: "Google access was revoked or expired. Reconnect Google Calendar." });
  assert.ok(item);
  assert.equal(item.href, "/schedule");
  assert.equal(item.tone, "coral");
  assert.match(item.text, /Reconnect on Schedule/);
});

test("the line keeps fixed wording, never Google's own error text", () => {
  const item = calendarAttention({ error: "invalid_grant: Token has been expired or revoked" });
  assert.ok(item);
  assert.doesNotMatch(item.text, /invalid_grant|revoked/);
});

test("no line when Google is not set up, never connected, or working", () => {
  assert.equal(calendarAttention("not-configured"), null);
  assert.equal(calendarAttention("not-connected"), null);
  assert.equal(calendarAttention({ email: "owner@example.test" }), null);
  assert.equal(calendarAttention({ email: null }), null);
});
