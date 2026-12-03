import Link from "next/link";
import { addDays, shortDate } from "@/lib/dates/week";
import { position, timeline, type TimelineRow } from "@/lib/work/work";
import { Empty, ScrollX } from "@/components/ui";

// The Work Asana timeline: the owner's open work as bars from start to due day,
// milestones as diamonds, one lane per project. Colleagues' milestones in the
// allowed projects show as hollow diamonds, read only, so the owner can plan
// around them. Drawn on the server from the same live read as the lists.

const href = (from: string | null) => (from ? `/work-asana?view=timeline&from=${from}` : "/work-asana?view=timeline");

export function WorkTimeline({
  items,
  today,
  from,
}: {
  items: Parameters<typeof timeline>[0];
  today: string;
  from?: string;
}) {
  const t = timeline(items, today, from);
  const pct = (day: string) => position(t, day);
  const todayAt = pct(today);

  return (
    <section aria-label="Timeline" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {shortDate(t.start)} to {shortDate(t.end)}
        </p>
        <div className="flex items-center gap-2">
          <Link
            href={href(addDays(t.start, -28))}
            scroll={false}
            className="btn-ghost px-4"
            aria-label="Four weeks earlier"
          >
            ←
          </Link>
          <Link href={href(null)} scroll={false} className="btn-ghost px-4">
            Now
          </Link>
          <Link
            href={href(addDays(t.start, 28))}
            scroll={false}
            className="btn-ghost px-4"
            aria-label="Four weeks later"
          >
            →
          </Link>
        </div>
      </div>

      {t.lanes.length === 0 ? (
        <Empty>
          Nothing dated in these weeks. Give your work a due day, and a start day for a bar, in the other views or by
          asking Claude.
        </Empty>
      ) : (
        <ScrollX label="Work timeline" className="card p-0">
          <div className="min-w-4xl">
            <div className="relative ml-56 h-8 border-b border-white/5">
              {Array.from({ length: t.weeks }, (_, i) => addDays(t.start, i * 7)).map((w) => (
                <span
                  key={w}
                  className="absolute top-2 border-l border-white/10 pl-1 text-2xs text-muted"
                  style={{ left: `${pct(w)}%` }}
                >
                  {shortDate(w)}
                </span>
              ))}
            </div>
            {t.lanes.map((lane) => (
              <section key={lane.key} aria-label={lane.title} className="border-b border-white/5 last:border-0">
                <h3 className="sticky left-0 px-5 pt-4 pb-2 text-sm font-semibold">{lane.title}</h3>
                <ul className="pb-3">
                  {lane.rows.map((row) => (
                    <Bar key={row.item.gid} row={row} pct={pct} todayAt={todayAt} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </ScrollX>
      )}

      <div className="flex flex-wrap gap-4 text-xs text-muted">
        <span className="flex items-center gap-2">
          <span className="h-2 w-5 rounded-full bg-linear-to-r from-royal to-aqua" /> Your task
        </span>
        <span className="flex items-center gap-2">
          <span className="size-2.5 rotate-45 bg-lavender" /> Your milestone
        </span>
        <span className="flex items-center gap-2">
          <span className="size-2.5 rotate-45 ring-2 ring-sand" /> A colleague&apos;s milestone
        </span>
        <span className="flex items-center gap-2">
          <span className="h-3 w-0.5 bg-coral" /> Today
        </span>
        {t.undated > 0 && <span>{t.undated} of yours have no due day yet.</span>}
      </div>
    </section>
  );
}

function Bar({ row, pct, todayAt }: { row: TimelineRow; pct: (d: string) => number; todayAt: number }) {
  const { item, from, to } = row;
  const left = Math.max(0, pct(from));
  const right = Math.min(100, pct(addDays(to, 1)));
  const when = from === to ? shortDate(to) : `${shortDate(from)} to ${shortDate(to)}`;
  const name = item.mine ? item.name : `${item.name} (a colleague's)`;
  return (
    <li className="flex h-8 items-center">
      <span className={`w-56 shrink-0 truncate px-5 text-xs ${item.mine ? "text-body" : "text-muted"}`} title={name}>
        {item.url ? (
          <a href={item.url} target="_blank" rel="noreferrer" className="hover:underline">
            {name}
          </a>
        ) : (
          name
        )}
      </span>
      <span className="relative h-full flex-1">
        {todayAt >= 0 && todayAt <= 100 && (
          <span className="absolute inset-y-0 w-0.5 bg-coral/70" style={{ left: `${todayAt}%` }} aria-hidden />
        )}
        {item.kind === "milestone" ? (
          <span
            className={`absolute top-1/2 size-3 -translate-1/2 rotate-45 ${item.mine ? "bg-lavender ring-2 ring-primary" : "ring-2 ring-sand"}`}
            style={{ left: `${(pct(to) + right) / 2}%` }}
            title={`${name}, ${when}`}
            role="img"
            aria-label={`Milestone, ${when}`}
          />
        ) : (
          <span
            className="absolute top-1/2 h-3 -translate-y-1/2 rounded-full bg-linear-to-r from-royal to-aqua"
            style={{ left: `${left}%`, width: `${Math.max(right - left, 0.6)}%` }}
            title={`${name}: ${when}`}
            role="img"
            aria-label={when}
          />
        )}
      </span>
    </li>
  );
}
