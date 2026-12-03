"use client";

import { useState, useTransition, type FormEvent } from "react";
import { ActionButton } from "@/app/life/kit";
import { toast } from "@/components/toaster";
import { Fold } from "@/components/ui";
import { NAME_MAX, type WorkItem, type WorkProject } from "@/lib/work/work";
import { addWork, rename, setDone, setDue } from "./actions";

// The Work Asana page's controls: the form that adds a task or milestone, and each
// item's buttons. Everything else on the page is drawn on the server from a live
// read of Asana.

export function AddWork({ projects }: { projects: WorkProject[] }) {
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [kind, setKind] = useState("task");
  const [dueOn, setDueOn] = useState("");
  const [project, setProject] = useState(projects[0]?.gid ?? "");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await addWork(name, kind, dueOn, project);
      if (r.error !== undefined) return void toast(r.error, { tone: "error" });
      setName("");
      setDueOn("");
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
          <select value={project} onChange={(e) => setProject(e.target.value)} className="field-input">
            {projects.map((p) => (
              <option key={p.gid} value={p.gid}>
                {p.name}
              </option>
            ))}
            <option value="">My Tasks only</option>
          </select>
        </label>
      </div>
      <button className="btn-primary" disabled={pending} aria-busy={pending}>
        {pending ? "Adding…" : "Add to Asana"}
      </button>
    </form>
  );
}

/** An item's buttons: done, a new due day, and a new name. Keyed to the item by the page. */
export function ItemControls({ item }: { item: WorkItem }) {
  const [pending, start] = useTransition();
  const [name, setName] = useState(item.name);

  const changeDue = (value: string) =>
    start(async () => {
      const r = await setDue(item.gid, value);
      if (r.error !== undefined) return void toast(r.error, { tone: "error" });
      toast(value ? "Due day moved in Asana." : "Due day cleared in Asana.");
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
      </div>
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
