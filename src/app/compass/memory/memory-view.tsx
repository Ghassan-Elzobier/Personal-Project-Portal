"use client";

import { useState, useTransition } from "react";
import { toast } from "@/components/toaster";
import { ToggleChip } from "@/components/ui";
import { FACT_MAX, type Remembered } from "@/lib/compass/fact";
import { WATCHES, type Watch } from "@/lib/compass/watch-list";
import { shortDate } from "@/lib/dates/week";
import { deleteFact, editFact, removeWatch, setWatch } from "./actions";

// What Compass remembers, and what the owner asked it to watch. Each tap saves through
// ./actions.ts and the page re-renders from the database; every row is keyed to its
// data, so a saved change replaces the row's local state.

const QUIET =
  "inline-flex min-h-11 cursor-pointer items-center px-1.5 text-sm text-muted transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-50";

type Run = (fn: () => Promise<{ error?: string }>, done: string, after?: () => void) => void;

function useSave(): [boolean, Run] {
  const [pending, start] = useTransition();
  const run: Run = (fn, done, after) =>
    start(async () => {
      const result = await fn();
      if (result.error) {
        toast(result.error, { tone: "error" });
        return;
      }
      toast(done);
      after?.();
    });
  return [pending, run];
}

function FactCard({ fact }: { fact: Remembered }) {
  const [pending, run] = useSave();
  const [mode, setMode] = useState<"read" | "edit" | "delete">("read");
  const [text, setText] = useState(fact.fact);
  const titleId = `fact-${fact.id}`;
  return (
    <article
      aria-labelledby={titleId}
      aria-busy={pending}
      className="space-y-2 rounded-xl bg-white/5 p-4 text-sm ring-1 ring-white/10"
    >
      {mode === "edit" ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => editFact(fact.id, text), "Note saved.");
          }}
        >
          <label className="block">
            <span id={titleId} className="field-label">
              Edit the note
            </span>
            <textarea
              value={text}
              maxLength={FACT_MAX}
              rows={2}
              onChange={(e) => setText(e.target.value)}
              className="field-input"
              required
            />
          </label>
          <div className="flex flex-wrap items-center gap-1">
            <button type="submit" disabled={pending} className="mr-1 btn-soft min-h-11 px-3.5">
              Save
            </button>
            <button
              type="button"
              disabled={pending}
              className={QUIET}
              onClick={() => {
                setText(fact.fact);
                setMode("read");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <p id={titleId} className="text-bright">
          {fact.fact}
        </p>
      )}
      <p className="text-muted">
        {fact.source} {fact.edited ? "Edited by you. " : ""}Kept until {shortDate(fact.expiresOn)}.
      </p>
      {mode === "delete" ? (
        <div role="group" aria-label="Delete this note for good?" className="flex flex-wrap items-center gap-x-1">
          <span className="mr-1 text-muted">Delete for good? It won&apos;t come back.</span>
          <button
            type="button"
            disabled={pending}
            className={QUIET}
            onClick={() => run(() => deleteFact(fact.id), "Deleted.")}
          >
            Delete
          </button>
          <button type="button" disabled={pending} className={QUIET} onClick={() => setMode("read")}>
            Keep it
          </button>
        </div>
      ) : mode === "read" ? (
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" disabled={pending} className={QUIET} onClick={() => setMode("edit")}>
            Edit
          </button>
          <button type="button" disabled={pending} className={QUIET} onClick={() => setMode("delete")}>
            Delete
          </button>
        </div>
      ) : null}
    </article>
  );
}

export function FactList({ facts }: { facts: Remembered[] }) {
  return (
    <ul className="space-y-2">
      {facts.map((f) => (
        <li key={`${f.id}:${f.fact}:${f.expiresOn}`}>
          <FactCard fact={f} />
        </li>
      ))}
    </ul>
  );
}

function WatchRow({ def, set }: { def: (typeof WATCHES)[number]; set: Watch | undefined }) {
  const [pending, run] = useSave();
  const [n, setN] = useState(set?.threshold ?? def.standard);
  const [before, after] = def.label.split("{n}");
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-white/5 px-4 py-2 text-sm ring-1 ring-white/10">
      <span className="flex flex-wrap items-center gap-x-1.5 text-body">
        {before.trim() && <span>{before.trim()}</span>}
        <select
          aria-label={`${def.label.replace("{n}", "how many")}: the number`}
          value={n}
          disabled={pending}
          onChange={(e) => {
            const next = Number(e.target.value);
            setN(next);
            if (set) run(() => setWatch(def.kind, next), "Watch changed.");
          }}
          className="field-input mt-0 min-h-11 w-auto"
        >
          {def.choices.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {after.trim() && <span>{after.trim()}</span>}
      </span>
      <span className="ml-auto">
        <ToggleChip
          pressed={!!set}
          disabled={pending}
          busy={pending}
          onClick={() =>
            set
              ? run(() => removeWatch(def.kind), "Watch stopped.")
              : run(() => setWatch(def.kind, n), "Compass will watch for it.")
          }
        >
          {set ? "Watching" : "Watch"}
        </ToggleChip>
      </span>
    </li>
  );
}

export function WatchList({ watches }: { watches: Watch[] }) {
  return (
    <ul className="space-y-2">
      {WATCHES.map((def) => {
        const set = watches.find((w) => w.kind === def.kind);
        return <WatchRow key={`${def.kind}:${set?.threshold ?? "off"}`} def={def} set={set} />;
      })}
    </ul>
  );
}
