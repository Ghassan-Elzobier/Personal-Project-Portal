"use client";

import { useState, useTransition, type FormEvent } from "react";
import { ActionButton } from "@/app/life/kit";
import { toast } from "@/components/toaster";
import { Fold } from "@/components/ui";
import { parseClock } from "@/lib/dates/week";
import { NAME_MAX, type WorkItem, type WorkProject } from "@/lib/work/work";
import { addWork, blockTime, gatherNow, moveToSection, rename, setDone, setDue, setStart } from "./actions";

/** Lengths offered for a block of time on a task, in minutes. */
const LENGTHS = [30, 45, 60, 90, 120, 180, 240];

// The Work Asana page's controls: the form that adds a task or milestone, and each
// item's buttons. Everything else on the page is drawn on the server from a live
// read of Asana.

export function AddWork({ projects }: { projects: WorkProject[] }) {
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [kind, setKind] = useState("task");
  const [dueOn, setDueOn] = useState("");
  const [startOn, setStartOn] = useState("");
  const [project, setProject] = useState(projects[0]?.gid ?? "");
  const [section, setSection] = useState("");
  const sections = projects.find((p) => p.gid === project)?.sections ?? [];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await addWork(name, kind, dueOn, project, kind === "milestone" ? "" : startOn, section);
      if (r.error !== undefined) return void toast(r.error, { tone: "error" });
      setName("");
      setDueOn("");
      setStartOn("");
      toast(kind === "milestone" ? "Milestone added to Asana." : "Task added to Asana.");
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4 card">
      <label className="block">
        <span className="field-label">What it is</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={NAME_MAX}
          autoComplete="off"
          className="field-input"
        />
      </label>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <label className="block">
          <span className="field-label">Kind</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)} className="field-input">
            <option value="task">Task</option>
            <option value="milestone">Milestone</option>
          </select>
        </label>
        <label className="block">
          <span className="field-label">Due</span>
          <input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} className="field-input" />
        </label>
        <label className="block">
          <span className="field-label">Project</span>
          <select
            value={project}
            onChange={(e) => {
              setProject(e.target.value);
              setSection("");
            }}
            className="field-input"
          >
            {projects.map((p) => (
              <option key={p.gid} value={p.gid}>
                {p.name}
              </option>
            ))}
            <option value="">My Tasks only</option>
          </select>
        </label>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {kind === "task" && (
          <label className="block">
            <span className="field-label">Starts</span>
            <input
              type="date"
              value={startOn}
              max={dueOn || undefined}
              onChange={(e) => setStartOn(e.target.value)}
              className="field-input"
            />
          </label>
        )}
        {sections.length > 0 && (
          <label className="block">
            <span className="field-label">Section</span>
            <select value={section} onChange={(e) => setSection(e.target.value)} className="field-input">
              <option value="">The project&apos;s default</option>
              {sections.map((x) => (
                <option key={x.gid} value={x.gid}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <button className="btn-primary" disabled={pending} aria-busy={pending}>
        {pending ? "Adding…" : "Add to Asana"}
      </button>
    </form>
  );
}

/** An item's buttons: done, a new due day, and a new name. Keyed to the item by the page. */
export function ItemControls({ item, projects }: { item: WorkItem; projects: WorkProject[] }) {
  const [pending, start] = useTransition();
  const [name, setName] = useState(item.name);

  const changeDue = (value: string) =>
    start(async () => {
      const r = await setDue(item.gid, value);
      if (r.error !== undefined) return void toast(r.error, { tone: "error" });
      toast(value ? "Due day moved in Asana." : "Due day cleared in Asana.");
    });

  const changeStart = (value: string) =>
    start(async () => {
      const r = await setStart(item.gid, value);
      if (r.error !== undefined) return void toast(r.error, { tone: "error" });
      toast(value ? "Start day set in Asana." : "Start day cleared in Asana.");
    });

  const changeSection = (value: string) =>
    start(async () => {
      const r = await moveToSection(item.gid, value);
      if (r.error !== undefined) return void toast(r.error, { tone: "error" });
      toast("Moved in Asana.");
    });

  // Sections it can move between: those of the allowed projects it is already in.
  const movable = item.places.flatMap((place) => {
    const project = projects.find((p) => p.gid === place.projectGid);
    return project && project.sections.length > 1 ? [{ place, project }] : [];
  });

  const submitName = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await rename(item.gid, name);
      if (r.error !== undefined) return void toast(r.error, { tone: "error" });
      toast("Renamed in Asana.");
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          action={() => setDone(item.gid, true)}
          done={item.kind === "milestone" ? "Milestone done." : "Task done."}
          label={`Mark ${item.name} done`}
        >
          Done
        </ActionButton>
        <label className="flex items-center gap-2 text-sm text-muted">
          <span>Due</span>
          <input
            type="date"
            defaultValue={item.dueOn ?? ""}
            onChange={(e) => changeDue(e.target.value)}
            disabled={pending}
            aria-busy={pending}
            aria-label={`Due day of ${item.name}`}
            className="field-input min-h-11 w-auto"
          />
        </label>
        {item.kind === "task" && (
          <label className="flex items-center gap-2 text-sm text-muted">
            <span>Starts</span>
            <input
              type="date"
              defaultValue={item.startOn ?? ""}
              max={item.dueOn ?? undefined}
              onChange={(e) => changeStart(e.target.value)}
              disabled={pending || item.dueOn === null}
              aria-busy={pending}
              aria-label={`Start day of ${item.name}`}
              title={item.dueOn === null ? "Give it a due day first." : undefined}
              className="field-input min-h-11 w-auto"
            />
          </label>
        )}
        {movable.map(({ place, project }) => (
          <label key={place.projectGid} className="flex min-w-0 items-center gap-2 text-sm text-muted">
            <span className="truncate">{project.name}</span>
            <select
              defaultValue={place.sectionGid ?? ""}
              onChange={(e) => changeSection(e.target.value)}
              disabled={pending}
              aria-busy={pending}
              aria-label={`Section of ${item.name} in ${project.name}`}
              className="field-input min-h-11 w-auto"
            >
              {place.sectionGid === null && <option value="">No section</option>}
              {project.sections.map((x) => (
                <option key={x.gid} value={x.gid}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {item.kind === "task" && <BlockTime item={item} />}
      <Fold title="Rename">
        <form onSubmit={submitName} className="flex flex-wrap items-end gap-3 pt-2">
          <label className="block min-w-0 flex-1 basis-56">
            <span className="field-label">New name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={NAME_MAX}
              autoComplete="off"
              aria-label={`New name for ${item.name}`}
              className="field-input"
            />
          </label>
          <button className="btn-soft" disabled={pending} aria-busy={pending}>
            Save name
          </button>
        </form>
      </Fold>
    </div>
  );
}

/**
 * Blocks time on a task in Google Calendar, linked back to it, so it shows on the
 * Schedule beside study and life. Nothing changes in Asana.
 */
function BlockTime({ item }: { item: WorkItem }) {
  const [pending, start] = useTransition();
  const [date, setDate] = useState("");
  const [at, setAt] = useState("09:00");
  const [minutes, setMinutes] = useState(60);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const from = parseClock(at);
    if (from === null) return void toast("Pick a start time.", { tone: "error" });
    start(async () => {
      const r = await blockTime(item.gid, date, from, minutes);
      if (r.error !== undefined) return void toast(r.error, { tone: "error" });
      toast("Time blocked in your calendar.");
    });
  };

  return (
    <Fold title="Block time">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3 pt-2">
        <label className="block">
          <span className="field-label">Day</span>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
            aria-label={`Day to work on ${item.name}`}
            className="field-input min-h-11 w-auto"
          />
        </label>
        <label className="block">
          <span className="field-label">Start</span>
          <input
            type="time"
            step={300}
            value={at}
            onChange={(e) => setAt(e.target.value)}
            required
            aria-label={`Start time for ${item.name}`}
            className="field-input min-h-11 w-auto"
          />
        </label>
        <label className="block">
          <span className="field-label">Length</span>
          <select
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            aria-label={`Length of time on ${item.name}`}
            className="field-input min-h-11 w-auto"
          >
            {LENGTHS.map((m) => (
              <option key={m} value={m}>
                {m < 60 ? `${m} min` : `${m / 60} h`}
              </option>
            ))}
          </select>
        </label>
        <button className="btn-soft" disabled={pending} aria-busy={pending}>
          {pending ? "Blocking…" : "Block time"}
        </button>
      </form>
    </Fold>
  );
}

/** Gathers the owner's open work into their private project now, rather than at the next scheduled run. */
export function GatherButton() {
  return (
    <ActionButton action={() => gatherNow()} done="Your work is gathered.">
      Sync now
    </ActionButton>
  );
}
