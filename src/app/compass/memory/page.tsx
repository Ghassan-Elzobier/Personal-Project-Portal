import type { Metadata } from "next";
import Link from "next/link";
import { requireOwner } from "@/lib/auth/access";
import { loadMemory } from "@/lib/portal/compass-memory";
import { Empty, ErrorNote, PageHeader, SectionTitle } from "@/components/ui";
import { FactList, WatchList } from "./memory-view";

export const metadata: Metadata = { title: "What Compass remembers" };
export const dynamic = "force-dynamic";

// Compass's memory: the short notes it keeps from how the owner answers its cards,
// each with where it came from, to edit or delete; and the watches the owner sets,
// which Compass checks in code and puts before its own ideas (.claude/rules/compass.md).

export default async function CompassMemoryPage() {
  await requireOwner();
  const loaded = await loadMemory();
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Compass" title="What Compass remembers">
        A few notes from how you answer its cards, so its ideas fit you better. Change or delete any; a deleted note
        doesn&apos;t come back.{" "}
        <Link href="/compass" className="link">
          Back to suggestions
        </Link>
      </PageHeader>
      {loaded.error !== undefined ? (
        <ErrorNote message={loaded.error} />
      ) : (
        <>
          <section aria-labelledby="watches-title">
            <SectionTitle>
              <span id="watches-title">Watches</span>
            </SectionTitle>
            <p className="mb-3 text-sm text-muted">
              Things you&apos;d like a word about. These come before Compass&apos;s own ideas.
            </p>
            <WatchList watches={loaded.watches} />
          </section>
          <section aria-labelledby="notes-title">
            <SectionTitle>
              <span id="notes-title">Notes</span>
            </SectionTitle>
            {loaded.facts.length === 0 ? (
              <Empty>Nothing yet. Compass notes a habit once a few answers show it.</Empty>
            ) : (
              <FactList facts={loaded.facts} />
            )}
          </section>
        </>
      )}
    </div>
  );
}
