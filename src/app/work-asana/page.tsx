import type { Metadata } from "next";
import { requireOwner } from "@/lib/auth/access";
import { loadWork } from "@/lib/work/operations";
import { groupWork, type WorkItem } from "@/lib/work/work";
import { Chip, DueDate, Empty, ErrorNote, PageHeader, SectionTitle } from "@/components/ui";
import { AddWork, ItemControls } from "./parts";

export const metadata: Metadata = { title: "Work Asana" };
export const dynamic = "force-dynamic";

// The owner's own tasks and milestones in their job's Asana, read live on every
// visit and changed there. Nothing is stored in the portal. For the owner alone:
// none of it becomes a study task, so mentors never see it. Claude reads and
// changes it too (list_work_tasks).

export default async function WorkAsanaPage() {
  await requireOwner();
  const loaded = await loadWork();
  const header = (
    <PageHeader eyebrow="Work" title="Work Asana">
      Your open tasks and milestones from your job&apos;s Asana, read live. Changes here go straight to Asana. Only work
      assigned to you shows, and only you see this page.
    </PageHeader>
  );

  if (loaded.error !== undefined) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        {header}
        <ErrorNote message={loaded.error} />
      </div>
    );
  }
  if (!loaded.configured) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        {header}
        <Empty>
          Not connected yet. Add a personal access token from your work Asana account and the workspace&apos;s id to the
          portal&apos;s settings (docs/SETUP.md, &quot;Work Asana&quot;), and your tasks show here.
        </Empty>
      </div>
    );
  }

  const { items, projects, today } = loaded.data;
  const g = groupWork(items, today);
  const sections: { title: string; items: WorkItem[]; empty?: string }[] = [
    { title: "Milestones", items: g.milestones, empty: "No open milestones assigned to you." },
    { title: "Overdue", items: g.overdue },
    { title: "This week", items: g.thisWeek, empty: "Nothing due this week." },
    { title: "Later", items: g.later },
    { title: "No due day", items: g.undated },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-10">
      {header}
      {sections
        .filter((s) => s.items.length > 0 || s.empty)
        .map((s) => (
          <section key={s.title} aria-label={s.title}>
            <SectionTitle>{s.title}</SectionTitle>
            {s.items.length === 0 ? (
              <Empty>{s.empty}</Empty>
            ) : (
              <ul className="space-y-3">
                {s.items.map((item) => (
                  <Row key={item.gid} item={item} today={today} />
                ))}
              </ul>
            )}
          </section>
        ))}

      <section aria-label="Add to Asana">
        <SectionTitle>Add to Asana</SectionTitle>
        <AddWork key={projects.map((p) => p.gid).join(",")} projects={projects} />
      </section>
    </div>
  );
}

function Row({ item, today }: { item: WorkItem; today: string }) {
  return (
    <li className="space-y-3 card">
      <div className="space-y-1">
        <h3 className="font-medium wrap-break-word">
          {item.url ? (
            <a href={item.url} target="_blank" rel="noreferrer" className="link">
              {item.name}
            </a>
          ) : (
            item.name
          )}
        </h3>
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {item.kind === "milestone" && <Chip tone="lilac">Milestone</Chip>}
          {item.projects.map((p) => (
            <span key={p} className="wrap-break-word">
              {p}
            </span>
          ))}
          <DueDate dueOn={item.dueOn} today={today} />
        </p>
      </div>
      <ItemControls key={`${item.gid}:${item.name}:${item.dueOn}`} item={item} />
    </li>
  );
}
