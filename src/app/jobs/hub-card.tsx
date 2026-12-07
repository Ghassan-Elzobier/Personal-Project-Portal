import Link from "next/link";
import { shortDate } from "@/lib/dates/week";
import type { Hub } from "@/lib/jobs/load";
import type { Roadmap } from "@/lib/study/load";
import { BandChip } from "./views";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "Thu", for a closing day within the week. */
const weekday = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });

/** Studying, the market and the job hunt, side by side, so each explains the others. */
export function HubCard({ hub, roadmap, today }: { hub: Hub; roadmap: Roadmap; today: string }) {
  const phase = roadmap.current;
  const due = hub.actions.filter((a) => a.next_action_on && a.next_action_on <= today);
  return (
    <section aria-label="Your goals" className="grid grid-cols-1 gap-4 md:grid-cols-3">
      <div className="space-y-2 card">
        <p className="eyebrow">Studying</p>
        {phase ? (
          <>
            <p className="font-semibold">
              Phase {phase.index + 1} of {roadmap.phases.length}: {phase.phase.name}
            </p>
            <p className="text-sm text-body tabular-nums">
              {phase.done} of {phase.total} done, about {Math.round(phase.hoursLeft)} h left
            </p>
            {hub.nextUnit && (
              <p className="text-sm text-body">
                Next:{" "}
                {hub.nextUnit.href ? (
                  <Link href={hub.nextUnit.href} className="link">
                    {hub.nextUnit.name}
                  </Link>
                ) : (
                  hub.nextUnit.name
                )}
                {hub.nextUnit.skills.length > 0 && (
                  <span className="text-muted">
                    . It teaches{" "}
                    {hub.nextUnit.skills
                      .map((s) => `${s.name} (${s.must + s.soft} ${s.must + s.soft === 1 ? "role" : "roles"})`)
                      .join(", ")}
                    .
                  </span>
                )}
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-body">Every phase is done.</p>
        )}
        <p className="flex">
          <Link href="/study" className="card-action">
            Open the roadmap
          </Link>
        </p>
      </div>

      <div className="space-y-2 card">
        <p className="eyebrow">The market</p>
        {hub.closest ? (
          <p className="text-sm text-body">
            Closest role:{" "}
            <Link
              href={`/jobs?role=${hub.closest.gid}`}
              className="font-medium text-white underline-offset-2 hover:underline"
            >
              {hub.closest.title}
            </Link>
            <span className="text-muted">, {hub.closest.company} </span>
            <BandChip band={hub.closest.fit.band} />
          </p>
        ) : (
          <p className="text-sm text-body">No close match yet.</p>
        )}
        {hub.biggestGap &&
          (hub.biggestGap.unlocks > 0 ? (
            <p className="text-sm text-body">
              Learn next: <span className="font-medium text-white">{hub.biggestGap.skill.name}</span>
              <span className="text-muted">
                , {plural(hub.biggestGap.unlocks, "role", "roles")} would move up a band. Required by{" "}
                {plural(hub.biggestGap.must, "role", "roles")} and not in your plan.
              </span>
            </p>
          ) : (
            <p className="text-sm text-body">
              Biggest gap: <span className="font-medium text-white">{hub.biggestGap.skill.name}</span>
              <span className="text-muted">
                , required by {plural(hub.biggestGap.must, "role", "roles")} and not in your plan.
              </span>
            </p>
          ))}
        {hub.nextSkill && (
          <p className="text-sm text-body">
            Most-asked skill on its way: <span className="font-medium text-white">{hub.nextSkill.skill.name}</span>
            <span className="text-muted">, required by {plural(hub.nextSkill.must, "role", "roles")}.</span>
          </p>
        )}
        <p className="flex">
          <Link href="/jobs?view=skills" className="card-action">
            See skills against the market
          </Link>
        </p>
      </div>

      <div className="space-y-2 card">
        <p className="eyebrow">Job hunt</p>
        <p className="text-sm text-body tabular-nums">
          {hub.fresh > 0 ? (
            <Link href="/jobs" className="text-white underline-offset-2 hover:underline">
              {plural(hub.fresh, "role", "roles")} new to you
            </Link>
          ) : (
            "No new roles to look at"
          )}
          {hub.fresh > 0 && <span className="text-muted">, {hub.freshNear} in London or remote</span>}
          {`. ${hub.active} in progress.`}
        </p>
        <p className="text-sm text-body tabular-nums">Sent this week: {hub.sentThisWeek}</p>
        {hub.closing.length > 0 && (
          <ul className="space-y-1 text-sm">
            {hub.closing.slice(0, 2).map((r) => (
              <li key={r.gid}>
                <Link
                  href={`/jobs?view=applications&role=${r.gid}`}
                  className="text-sand underline-offset-2 hover:underline"
                >
                  Closes {weekday(r.details.closesOn as string)}
                </Link>
                <span className="text-muted">
                  : {r.title}, {r.company}
                </span>
              </li>
            ))}
          </ul>
        )}
        {due.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {due.slice(0, 2).map((a) => (
              <li key={a.gid}>
                <Link
                  href={`/jobs?view=applications&role=${a.gid}`}
                  className="text-sand underline-offset-2 hover:underline"
                >
                  {a.next_action}
                </Link>
                <span className="text-muted">, {a.company}</span>
              </li>
            ))}
          </ul>
        ) : hub.actions[0] ? (
          <p className="text-sm text-body">
            Next action: {hub.actions[0].next_action}, {shortDate(hub.actions[0].next_action_on as string)}
          </p>
        ) : hub.unplanned > 0 ? (
          <p className="text-sm text-body">
            Nothing due, but {plural(hub.unplanned, "role needs", "roles need")} a next step.
          </p>
        ) : (
          <p className="text-sm text-muted">Nothing due. Choose up to two things to do this week.</p>
        )}
        {hub.failing > 0 && (
          <p className="text-sm text-coral">{plural(hub.failing, "feed", "feeds")} could not be read last time.</p>
        )}
        <p className="flex">
          <Link href="/jobs?view=applications" className="card-action">
            Open applications
          </Link>
        </p>
      </div>
    </section>
  );
}
