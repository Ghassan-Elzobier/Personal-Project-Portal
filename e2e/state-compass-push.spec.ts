import { expect, test } from "@playwright/test";
import { BASE_URL } from "./env";

// Compass's push, from the row on /compass. The browser's push service is a stub: a
// made-up PushManager hands back a made-up subscription, so no real push service is
// called. Turn on asks only after the tap, saves the subscription with a key pair
// the portal made, and the row says it is on at once and after a reload; Turn off
// unsubscribes this phone and forgets it, as the seed leaves it. The worker script
// itself loads signed out, and the pages' policy lets it register.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__asked = 0;
    w.__unsubscribed = 0;
    let current: unknown = null;
    const pushManager = {
      getSubscription: async () => current,
      subscribe: async (options: { applicationServerKey: Uint8Array }) => {
        w.__keyBytes = options.applicationServerKey.byteLength;
        const sub = {
          endpoint: "https://push.example.test/send/made-up-e2e",
          toJSON: () => ({
            endpoint: "https://push.example.test/send/made-up-e2e",
            keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) },
          }),
          unsubscribe: async () => {
            current = null;
            w.__unsubscribed = (w.__unsubscribed as number) + 1;
            return true;
          },
        };
        current = sub;
        return sub;
      },
    };
    const registration = { scope: "/", pushManager };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        register: async () => registration,
        ready: Promise.resolve(registration),
        getRegistration: async () => registration,
      },
    });
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: {
        permission: "default",
        requestPermission: async () => {
          w.__asked = (w.__asked as number) + 1;
          return "granted";
        },
      },
    });
  });
});

test("Turn on sends urgent suggestions to this phone, and Turn off stops it in one tap", async ({ page }) => {
  await page.goto("/compass");
  const row = page.getByRole("region", { name: "Urgent suggestions on this phone" });
  await expect(row.getByText("Everything stays here too.")).toBeVisible();
  // Nothing is asked before the tap.
  expect(await page.evaluate(() => (window as unknown as { __asked: number }).__asked)).toBe(0);

  await row.getByRole("button", { name: "Turn on" }).click();
  await expect(row.getByRole("button", { name: "Turn off" })).toBeVisible();
  await expect(row.getByText(/^On\./)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __asked: number }).__asked)).toBe(1);
  // The portal made a real VAPID key pair: its public half is a 65-byte P-256 point.
  expect(await page.evaluate(() => (window as unknown as { __keyBytes: number }).__keyBytes)).toBe(65);

  await page.reload();
  await expect(row.getByRole("button", { name: "Turn off" })).toBeVisible();

  await row.getByRole("button", { name: "Turn off" }).click();
  await expect(row.getByRole("button", { name: "Turn on" })).toBeVisible();
  await page.reload();
  await expect(row.getByRole("button", { name: "Turn on" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Turn off" })).toHaveCount(0);
});

test("the service worker loads signed out, never sent to sign in", async ({ playwright }) => {
  const signedOut = await playwright.request.newContext({ baseURL: BASE_URL });
  const res = await signedOut.get("/sw.js", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("javascript");
  expect(await res.text()).toContain("showNotification");
  await signedOut.dispose();
});

test("the pages' policy lets the portal's own service worker register", async ({ browser }) => {
  // A page without the stub: the browser's real service worker container.
  const context = await browser.newContext({ baseURL: BASE_URL });
  const page = await context.newPage();
  await page.goto("/login");
  const registered = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await reg.unregister();
    return true;
  });
  expect(registered).toBe(true);
  await context.close();
});
