"use client";

import { useState, useTransition } from "react";
import { CopyButton } from "@/components/copy-button";
import { toast } from "@/components/toaster";
import { makeMetricsKey, stopMetricsKey } from "./actions";

// "Let R&D see Compass's counts": the owner makes R&D's key here once and copies it
// into the GitHub Actions secret COMPASS_METRICS_KEY. The key is shown once, right
// after it is made; the database keeps only its hash. It reads counts per signal and
// nothing else, never a card's words (supabase/migrations/*_compass_metrics.sql).

export function MetricsKey({ registered, lastRead }: { registered: boolean; lastRead: string | null }) {
  const [pending, start] = useTransition();
  const [secret, setSecret] = useState<string | null>(null);

  const make = () => {
    if (registered && !window.confirm("Make a new key? The one in GitHub stops working.")) return;
    start(async () => {
      const result = await makeMetricsKey();
      if (result.error || !result.secret) {
        toast(result.error ?? "The key could not be made.", { tone: "error" });
        return;
      }
      setSecret(result.secret);
    });
  };

  const stop = () => {
    if (!window.confirm("Stop R&D seeing Compass's counts? The key in GitHub stops working.")) return;
    start(async () => {
      const result = await stopMetricsKey();
      if (result.error) {
        toast(result.error, { tone: "error" });
        return;
      }
      setSecret(null);
      toast("R&D no longer sees Compass's counts.");
    });
  };

  return (
    <section aria-label="Let R&D see Compass's counts" className="space-y-3 rounded-xl bg-white/5 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0">
          <span className="block text-body">Let R&D see Compass&apos;s counts</span>
          <span className="block text-xs text-muted">
            {registered
              ? lastRead
                ? `On. R&D last read the counts ${lastRead}.`
                : "On. R&D reads the counts on its next Compass run."
              : "Only how many suggestions you took or dismissed, per kind. Never what they said."}
          </span>
        </p>
        <div className="flex gap-2">
          {registered && (
            <button
              type="button"
              className="btn-ghost px-3 py-1.5 text-xs"
              disabled={pending}
              aria-busy={pending}
              onClick={stop}
            >
              Stop
            </button>
          )}
          <button
            type="button"
            className="btn-soft px-3 py-1.5 text-xs"
            disabled={pending}
            aria-busy={pending}
            onClick={make}
          >
            {registered ? "Make a new key" : "Make a key"}
          </button>
        </div>
      </div>
      {secret && (
        <div className="space-y-2">
          <p className="text-xs text-muted">
            Shown once. In GitHub, add it as the Actions secret <code className="text-bright">COMPASS_METRICS_KEY</code>
            .
          </p>
          <div className="flex items-center gap-2">
            <code aria-label="R&D's key" className="min-w-0 flex-1 truncate rounded-lg bg-black/30 px-2 py-1.5 text-xs">
              {secret}
            </code>
            <CopyButton value={secret} className="btn-ghost px-3 py-1.5 text-xs" />
          </div>
        </div>
      )}
    </section>
  );
}
