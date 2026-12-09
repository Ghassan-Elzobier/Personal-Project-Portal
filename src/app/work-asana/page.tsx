import type { Metadata } from "next";
import { requireOwner } from "@/lib/auth/access";
import { loadWork } from "@/lib/work/operations";
import { groupByPlace, groupWork, leftOutNote, type WorkItem, type WorkProject } from "@/lib/work/work";
import { Chip, DueDate, Empty, ErrorNote, PageHeader, SectionTitle, ToggleChip } from "@/components/ui";
import { shortDate } from "@/lib/dates/week";
import { AddWork, GatherButton, ItemControls } from "./parts";
import { WorkTimeline } from "./timeline";

export const metadata: Metadata = { title: "Work Asana" };
export const dynamic = "force-dynamic";

// The owner's own tasks and milestones in their job's Asana, read live on every
// visit and changed there. Nothing is stored in the portal. For the owner alone:
// none of it becomes a study task, so mentors never see it. Claude reads and
// changes it too (list_work_tasks). Three views, kept in the address so links and
// Back work: by due day (the default), by project and section, and a timeline
// that also shows colleagues' milestones in the allowed projects, read only.

const VIEWS = [
  { key: "list", label: "By due day" },
  { key: "projects", label: "By project" },
  { key: "timeline", label: "Timeline" },
] as const;
type View = (typeof VIEWS)[number]["key"];

const viewHref = (view: View) => (view === "list" ? "/work-asana" : `/work-asana?view=${view}`);

export default async function WorkAsanaPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; from?: string }>;
}) {
  await requireOwner();
  const { view: asked, from } = await searchParams;
  const view: View = VIEWS.some((v) => v.key === asked) ? (asked as View) : "list";
  // Only the timeline shows colleagues' milestones, and they take a read of every allowed project.
  const loaded = await loadWork({ milestones: view === "timeline" });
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

  const { items, milestones, projects, leftOut, today, gathered, privateProject } = loaded.data;
  const leftOutMessage = leftOutNote(leftOut);
  const switcher = (
    <nav aria-label="Views" className="flex flex-wrap gap-2">
      {VIEWS.map((v) => (
        <ToggleChip key={v.key} href={viewHref(v.key)} active={v.key === view}>
          {v.label}
        </ToggleChip>
      ))}
    </nav>
  );

  return (
    <div className={`mx-auto space-y-10 ${view === "timeline" ? "max-w-6xl" : "max-w-3xl"}`}>
      <div className="space-y-4">
        {header}
        {switcher}
        {leftOutMessage && <ErrorNote title="Projects left out" message={leftOutMessage} />}
        {gathered && "error" in gathered && <ErrorNote title="Not gathered" message={gathered.error} />}
        {gathered && !("error" in gathered) && gathered.portfolioError && (
          <ErrorNote title="Portfolio not filled" message={gathered.portfolioError} />
        )}
        {gathered && !("error" in gathered) && (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
            <div className="space-y-1">
              {gathered.project && (
                <p>
                  Everything assigned to you is also in <span className="text-body">{gathered.project}</span>
                  {gathered.left > 0 ? `, with ${gathered.left} more to add on the next sync.` : "."}
                  {gathered.refused > 0 &&
                    ` Asana would not let the portal add ${gathered.refused === 1 ? "1 task" : `${gathered.refused} tasks`}; ${gathered.refused === 1 ? "it shows" : "they show"} here all the same.`}
                </p>
              )}
              {gathered.portfolio && !gathered.portfolioError && (
                <p>
                  Every project you have work in is in <span className="text-body">{gathered.portfolio}</span>.
                </p>
              )}
            </div>
            <GatherButton />
          </div>
        )}
      </div>
      {view === "timeline" ? (
        <WorkTimeline items={[...items, ...milestones]} today={today} from={from} />
      ) : view === "projects" ? (
        <ByProject items={items} projects={projects} today={today} aside={privateProject} />
      ) : (
        <ByDue items={items} projects={projects} today={today} />
      )}

      {view !== "timeline" && (
        <section aria-label="Add to Asana">
          <SectionTitle>Add to Asana</SectionTitle>
          <AddWork key={projects.map((p) => p.gid).join(",")} projects={projects} />
        </section>
      )}
    </div>
  );
}

type ViewProps = { items: WorkItem[]; projects: WorkProject[]; today: string };

function ByDue({ items, projects, today }: ViewProps) {
  const g = groupWork(items, today);
  const sections: { title: string; items: WorkItem[]; empty?: string }[] = [
    { title: "Milestones", items: g.milestones, empty: "No open milestones assigned to you." },
    { title: "Overdue", items: g.overdue },
    { title: "This week", items: g.thisWeek, empty: "Nothing due this week." },
    { title: "Later", items: g.later },
    { title: "No due day", items: g.undated },
  ];
  return sections
    .filter((s) => s.items.length > 0 || s.empty)
    .map((s) => (
      <section key={s.title} aria-label={s.title}>
        <SectionTitle>{s.title}</SectionTitle>
        {s.items.length === 0 ? (
          <Empty>{s.empty}</Empty>
        ) : (
          <ul className="space-y-3">
            {s.items.map((item) => (
              <Row key={item.gid} item={item} today={today} projects={projects} />
            ))}
          </ul>
        )}
      </section>
    ));
}

function ByProject({ items, projects, today, aside }: ViewProps & { aside: string | null }) {
  const groups = groupByPlace(items, aside);
  if (groups.length === 0) return <Empty>Nothing open is assigned to you. Add something below.</Empty>;
  return groups.map((g) => {
    const title = g.section ? `${g.project} · ${g.section}` : g.project;
    return (
      <section key={g.key} aria-label={title}>
        <SectionTitle>
          <span className="wrap-break-word">
            {g.project}
            {g.section && <span className="font-normal text-muted"> · {g.section}</span>}
          </span>
        </SectionTitle>
        <ul className="space-y-3">
          {g.items.map((item) => (
            <Row key={item.gid} item={item} today={today} projects={projects} />
          ))}
        </ul>
      </section>
    );
  });
}

function Row({ item, today, projects }: { item: WorkItem; today: string; projects: WorkProject[] }) {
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
          {item.places.map((p) => (
            <span key={p.projectGid} className="wrap-break-word">
              {p.section ? `${p.project} · ${p.section}` : p.project}
            </span>
          ))}
          {item.startOn && <span>From {shortDate(item.startOn)}</span>}
          <DueDate dueOn={item.dueOn} today={today} />
        </p>
      </div>
      <ItemControls
        key={`${item.gid}:${item.name}:${item.startOn}:${item.dueOn}:${item.places.map((p) => p.sectionGid).join(",")}`}
        item={item}
        projects={projects}
      />
    </li>
  );
}
