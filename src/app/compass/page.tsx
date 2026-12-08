import type { Metadata } from "next";
import Link from "next/link";
import { requireOwner } from "@/lib/auth/access";
import { readPush } from "@/lib/compass/push-store";
import { metricsKeyStatus } from "@/lib/compass/store";
import { cronSecret } from "@/lib/config/env";
import { now } from "@/lib/dates/clock";
import { ago } from "@/lib/errors/dashboard";
import { loadCompass } from "@/lib/portal/compass";
import { today } from "@/lib/portal/data";
import { Empty, ErrorNote, PageHeader } from "@/components/ui";
import { CompassCards } from "./compass-card";
import { MetricsKey } from "./metrics-key";
import { PushRow } from "./push-row";

export const metadata: Metadata = { title: "Compass" };
export const dynamic = "force-dynamic";

// Every open Compass card, most sure first. Today shows the first three; this is
// the rest. Compass suggests and the owner acts (.claude/rules/compass.md). Below
// them, the row that sends urgent ones to the owner's phone (push-row.tsx), and the
// one that lets R&D see Compass's counts, never its cards.

export default async function CompassPage() {
  await requireOwner();
  const [loaded, key, push] = await Promise.all([
    loadCompass(),
    metricsKeyStatus().catch(() => null),
    readPush(today()).catch(() => null),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Suggestions" title="Compass">
        A few ideas Compass noticed. Take any that help, and leave the rest.{" "}
        <Link href="/compass/memory" className="link">
          What Compass remembers
        </Link>
      </PageHeader>
      {loaded.error !== undefined ? (
        <ErrorNote message={loaded.error} />
      ) : loaded.cards.length === 0 ? (
        <Empty>Nothing to suggest right now. Enjoy the quiet.</Empty>
      ) : (
        <CompassCards cards={loaded.cards} />
      )}
      {push && <PushRow on={push.subscriptions.length > 0} ready={cronSecret() !== null} />}
      {key && <MetricsKey registered={key.registered} lastRead={key.lastUsedAt ? ago(key.lastUsedAt, now()) : null} />}
    </div>
  );
}
