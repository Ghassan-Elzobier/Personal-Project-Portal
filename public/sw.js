// The portal's service worker: Compass's pushes, and nothing else (no caching, no
// fetch handler). Registered from /compass only after the owner taps "Turn on"
// (src/app/compass/push-row.tsx). A push shows the fixed words the server wrote for
// its kind (src/lib/compass/push.ts), plain text only, and a tap always opens
// /compass, never a link from the push or from data. src/lib/supabase/session.ts lets
// this file past the sign-in redirect, since the browser fetches it without a page.

const OPENS = "/compass";
const FALLBACK = { title: "Compass", body: "Compass has a suggestion. Have a look when it suits you." };

function plain(value, fallback, max) {
  return typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : fallback;
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = plain(data && data.title, FALLBACK.title, 40);
  const body = plain(data && data.body, FALLBACK.body, 160);
  event.waitUntil(self.registration.showNotification(title, { body, icon: "/icons/icon-192.png", tag: "compass" }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(OPENS));
});
