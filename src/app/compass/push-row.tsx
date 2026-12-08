"use client";

import { useTransition } from "react";
import { toast } from "@/components/toaster";
import { applicationServerKey, PUSH_NOT_SET_UP } from "@/lib/compass/push-key";
import { pushKey, turnOffPush, turnOnPush } from "./actions";

// "Urgent suggestions on this phone": Compass's web push, asked for only after the
// owner taps Turn on (a browser asks for notifications only after a tap, and iPhone
// only from a Home Screen app). Only a bill going out or food best eaten today is
// pushed, at most twice a day and never at night (src/lib/compass/push.ts); every
// suggestion stays on this page too. Turn off is one tap: this phone unsubscribes and
// the portal forgets every subscription. `on` is the server's answer, so the row
// changes the moment a tap saves.

const ROW = "Urgent suggestions on this phone";

function supported(): boolean {
  return (
    typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
  );
}

async function thisPhone(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export function PushRow({ on, ready }: { on: boolean; ready: boolean }) {
  const [pending, start] = useTransition();

  const turnOn = () => {
    if (!supported()) {
      toast("This browser can't show notifications. On iPhone, add the portal to the Home Screen first.", {
        tone: "error",
      });
      return;
    }
    // Asked straight from the tap, as browsers require.
    const asking = Notification.requestPermission();
    start(async () => {
      try {
        if ((await asking) !== "granted") {
          toast("Notifications are off for the portal. Allow them in the phone's settings, then try again.", {
            tone: "error",
          });
          return;
        }
        const key = await pushKey();
        if (key.error || !key.publicKey) {
          toast(key.error ?? "Push couldn't be set up.", { tone: "error" });
          return;
        }
        const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
        await navigator.serviceWorker.ready;
        // One made with an older key would never receive: start afresh.
        await (await reg.pushManager.getSubscription())?.unsubscribe();
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey(key.publicKey),
        });
        const saved = await turnOnPush(sub.toJSON());
        if (saved.error) {
          await sub.unsubscribe().catch(() => undefined);
          toast(saved.error, { tone: "error" });
          return;
        }
        toast("Urgent suggestions will come to this phone.");
      } catch {
        toast("This phone couldn't turn on notifications. Try again.", { tone: "error" });
      }
    });
  };

  const turnOff = () => {
    start(async () => {
      if (supported()) await (await thisPhone().catch(() => null))?.unsubscribe().catch(() => undefined);
      const result = await turnOffPush();
      if (result.error) {
        toast(result.error, { tone: "error" });
        return;
      }
      toast("Push is off. Suggestions stay here.");
    });
  };

  return (
    <section aria-label={ROW} className="space-y-3 rounded-xl bg-white/5 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0">
          <span className="block text-body">{ROW}</span>
          <span className="block text-xs text-muted">
            {!ready
              ? PUSH_NOT_SET_UP
              : on
                ? "On. A bill going out or food best eaten today, at most twice a day, never at night."
                : "Only a bill going out or food best eaten today, at most twice a day and never at night. " +
                  "Everything stays here too. On iPhone, add the portal to the Home Screen first."}
          </span>
        </p>
        {on ? (
          <button
            type="button"
            className="btn-ghost px-3 py-1.5 text-xs"
            disabled={pending}
            aria-busy={pending}
            onClick={turnOff}
          >
            Turn off
          </button>
        ) : (
          <button
            type="button"
            className="btn-soft px-3 py-1.5 text-xs"
            disabled={pending || !ready}
            aria-busy={pending}
            onClick={turnOn}
          >
            Turn on
          </button>
        )}
      </div>
    </section>
  );
}
