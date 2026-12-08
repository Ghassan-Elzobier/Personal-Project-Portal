import { test } from "node:test";
import assert from "node:assert/strict";
import { applicationServerKey } from "./push-key.ts";

test("a base64url VAPID public key becomes the bytes PushManager takes", () => {
  const bytes = Uint8Array.from({ length: 65 }, (_, i) => (i * 37) % 256);
  const key = Buffer.from(bytes).toString("base64url");
  assert.deepEqual([...applicationServerKey(key)], [...bytes]);
  assert.deepEqual([...applicationServerKey("-_8")], [0xfb, 0xff]);
});
