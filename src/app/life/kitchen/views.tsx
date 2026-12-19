"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "@/components/toaster";
import { FSA_ADVICE } from "@/lib/life/leftovers";
import type { Unit } from "@/lib/life/ingredients";
import {
  cookExtra,
  cookPlanned,
  freezePack,
  markStaple,
  moveCookSession,
  setBatch,
  setBatchFineUntil,
  setStock,
  editStock,
  uncook,
} from "../actions";
import { ActionButton, MoveWhen, Sheet, useAction } from "../kit";

// ---------------------------------------------------------------------------
// Fridge and freezer
// ---------------------------------------------------------------------------

export type CookSessionRow = {
  key: string;
  date: string;
  start: number;
  when: string;
  /** Where the Schedule has it. */
  time: number;
  due: boolean;
  note?: string;
  clash: boolean;
  /** Made from cook days already gone when the week was planned. */
  catchUp: boolean;
  cooks: { id: string; name: string; recipe: string; portions: number; freeze: number }[];
};

export function FridgeView({
  start,
  sessions,
  days,
  batches,
  recipes,
}: {
  start: string | null;
  sessions: CookSessionRow[];
  days: { date: string; label: string }[];
  batches: {
    gid: string;
    name: string;
    recipe: string;
    cooked: string;
    remaining: number;
    portions: number;
    location: "fridge" | "freezer";
    eatBy: string;
    late: boolean;
    soon: boolean;
    /** The owner said it is still fine until eatBy, past the rule's day. */
    ownCall: boolean;
    /** The next later day "Still fine until" offers, while there is one. */
    stillFine: { until: string; label: string } | null;
    canFreeze: boolean;
    rice: boolean;
  }[];
  recipes: { key: string; name: string }[];
}) {
  const [extra, setExtra] = useState(false);
  const [rec, setRec] = useState(recipes[0]?.key ?? "");
  const [n, setN] = useState("4");
  const { pending, run } = useAction();
  return (
    <div className="space-y-4">
      {sessions.length > 0 && start && (
        <section className="space-y-2" aria-label="To cook">
          <h2 className="px-1 eyebrow">To cook this week</h2>
          {sessions.map((x) => (
            <CookSession key={x.key} start={start} session={x} days={days} />
          ))}
          <p className="px-1 text-xs text-faint">
            Cooked it takes the ingredients out of the cupboard and puts the portions in the fridge, the later ones in
            the freezer.
          </p>
        </section>
      )}

      <section className="space-y-2" aria-label="Cooked food">
        <h2 className="px-1 eyebrow">Cooked food</h2>
        {batches.length ? (
          <ul className="divide-y divide-white/5 card-life p-0">
            {batches.map((b) => (
              <li key={b.gid} className="space-y-2 p-3">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{b.name}</p>
                    <p className={`text-xs ${b.late ? "text-coral" : b.soon ? "text-sand" : "text-muted"}`}>
                      {b.location === "fridge" ? "Fridge" : "Freezer"} · cooked {b.cooked.toLowerCase()} ·{" "}
                      {b.late
                        ? "past its fridge time: bin it"
                        : b.ownCall
                          ? `your call: fine until ${b.eatBy.toLowerCase()}`
                          : `eat by ${b.eatBy.toLowerCase()}`}
                      {b.rice && b.location === "fridge" ? " (rice: one day)" : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-xl font-bold tabular-nums">
                    {b.remaining}
                    <span className="text-sm font-normal text-muted">/{b.portions}</span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    action={() => setBatch(b.gid, Math.max(0, b.remaining - 1), null)}
                    className="btn-soft px-3 py-1.5 text-xs"
                    label={`One less ${b.name}`}
                  >
                    − 1
                  </ActionButton>
                  <ActionButton
                    action={() => setBatch(b.gid, b.remaining + 1, null)}
                    className="btn-soft px-3 py-1.5 text-xs"
                    disabled={b.remaining >= b.portions}
                    label={`One more ${b.name}`}
                  >
                    + 1
                  </ActionButton>
                  {b.location === "fridge" && b.canFreeze && (
                    <ActionButton
                      action={() => setBatch(b.gid, null, "freezer")}
                      className="btn-soft px-3 py-1.5 text-xs"
                    >
                      Moved to freezer
                    </ActionButton>
                  )}
                  {b.location === "freezer" && (
                    <ActionButton
                      action={() => setBatch(b.gid, null, "fridge")}
                      className="btn-soft px-3 py-1.5 text-xs"
                    >
                      Moved to fridge
                    </ActionButton>
                  )}
                  {b.location === "fridge" && b.stillFine && (b.soon || b.late) && (
                    <ActionButton
                      action={() => setBatchFineUntil(b.gid, b.stillFine!.until)}
                      className="btn-soft px-3 py-1.5 text-xs"
                      confirm={`${FSA_ADVICE} Keep ${b.name} in the plan until ${b.stillFine.label} anyway?`}
                    >
                      Still fine until {b.stillFine.label}
                    </ActionButton>
                  )}
                  {b.ownCall && (
                    <ActionButton
                      action={() => setBatchFineUntil(b.gid, null)}
                      className="btn-soft px-3 py-1.5 text-xs"
                    >
                      Back to its eat-by
                    </ActionButton>
                  )}
                  <ActionButton
                    action={() => uncook(b.gid)}
                    className="px-3 py-1.5 text-xs text-faint hover:text-coral"
                    confirm={`Undo cooking ${b.name}? Its ingredients go back in the cupboard.`}
                  >
                    Undo cook
                  </ActionButton>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card-life text-sm text-muted">Nothing cooked yet. Tap Cooked it after a cook session.</p>
        )}
      </section>

      <section className="space-y-3 card-life">
        <button type="button" onClick={() => setExtra((x) => !x)} className="text-sm text-mint" aria-expanded={extra}>
          {extra ? "Never mind" : "Cooked something off the plan?"}
        </button>
        {extra && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(() => cookExtra(rec, Number(n)), "In the fridge.");
              if (ok) setExtra(false);
            }}
          >
            <label className="min-w-0 flex-1 basis-48">
              <span className="field-label">Recipe</span>
              <select className="field-input" value={rec} onChange={(e) => setRec(e.target.value)}>
                {recipes.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="w-24">
              <span className="field-label">Portions</span>
              <input className="field-input" inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} />
            </label>
            <button type="submit" disabled={pending} aria-busy={pending} className="btn-life">
              Add
            </button>
          </form>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cupboard
// ---------------------------------------------------------------------------

export function CupboardView({
  rows,
}: {
  rows: {
    item: string;
    name: string;
    aisle: string;
    unit: Unit;
    staple: boolean;
    qty: number;
    amount: string | null;
    status: "have" | "low" | "out" | null;
    goodUntil: string | null;
    /** The next pack's date, when another pack still good has a later one. */
    thenUntil: string | null;
    /** How much is past its date, when some of it is still good too. */
    pastAmount: string | null;
    /** How much of it is in the freezer, when some is. */
    frozenAmount: string | null;
    /** Its last good day is today and no cook uses the rest: "Freeze the 300 g of pork mince today". */
    freeze: { qty: number; goodUntil: string; text: string } | null;
    soon: boolean;
    /** Past its date: no list, plan or cost counts it any more. */
    past: boolean;
    known: boolean;
    /** Fresh food with some in: how it keeps now, for the Edit sheet. */
    keeping: Keeps | null;
  }[];
}) {
  const [filter, setFilter] = useState<"have" | "staples" | "all">("have");
  const [edit, setEdit] = useState<(typeof rows)[number] | null>(null);
  const shown = rows.filter((r) =>
    filter === "all" ? true : filter === "staples" ? r.staple : !r.staple && r.qty > 0,
  );
  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-2xl bg-white/5 p-1" role="group" aria-label="Show">
        {(
          [
            ["have", "In stock"],
            ["staples", "Staples"],
            ["all", "Everything"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            aria-pressed={filter === k}
            className={`min-h-10 flex-1 rounded-xl text-sm ${filter === k ? "bg-fern font-semibold" : "text-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {filter === "staples" && (
        <p className="px-1 text-xs text-muted">
          Staples a shop brings count down as you cook, and turn low when they won&apos;t last the week. Mark one low or
          out and it goes on the next list.
        </p>
      )}
      {shown.length ? (
        <ul className="divide-y divide-white/5 card-life p-0">
          {shown.map((r) => (
            <li key={r.item} className="flex min-w-0 items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className={`font-medium ${r.past ? "text-coral" : r.soon ? "text-sand" : ""}`}>{r.name}</p>
                <p className="text-xs text-muted">
                  {r.staple
                    ? `${
                        r.status === "have"
                          ? "Have it"
                          : r.status === "low"
                            ? "Running low"
                            : r.status === "out"
                              ? "Out"
                              : "Not checked"
                      }${r.amount ? ` · about ${r.amount} left` : ""}`
                    : (r.amount ?? "None")}
                  {r.past && !r.pastAmount
                    ? " · past its date: no longer counted"
                    : r.goodUntil
                      ? ` · good until ${r.goodUntil.toLowerCase()}${r.thenUntil ? `, then ${r.thenUntil.toLowerCase()}` : ""}`
                      : ""}
                  {r.soon ? " · use soon" : ""}
                  {r.pastAmount ? ` · ${r.pastAmount} past its date: no longer counted` : ""}
                  {r.frozenAmount ? ` · ${r.frozenAmount} frozen` : ""}
                </p>
                {r.freeze && <p className="text-xs text-sky-300">{r.freeze.text}</p>}
              </div>
              {r.freeze && <FreezeButton item={r.item} name={r.name} freeze={r.freeze} />}
              {r.staple ? (
                <StapleToggle item={r.item} status={r.status} />
              ) : (
                <button type="button" onClick={() => setEdit(r)} className="btn-soft shrink-0 px-3 py-1.5 text-xs">
                  Edit
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="card-life text-sm text-muted">
          {filter === "have" ? "Nothing counted in yet. Confirming a delivery fills this in." : "Nothing here."}
        </p>
      )}
      <Sheet open={edit !== null} onClose={() => setEdit(null)} title={edit ? edit.name : ""}>
        {edit && <StockForm row={edit} onDone={() => setEdit(null)} />}
      </Sheet>
    </div>
  );
}

/**
 * "Freeze it": the rest of a pack on its last good day goes in the freezer, where
 * later cooks find it for free, with a defrost reminder the evening before.
 */
function FreezeButton({
  item,
  name,
  freeze,
}: {
  item: string;
  name: string;
  freeze: { qty: number; goodUntil: string };
}) {
  const { pending, run } = useAction();
  const { qty, goodUntil } = freeze;
  const undo = () => void run(() => freezePack(item, goodUntil, qty, true));
  return (
    <button
      type="button"
      disabled={pending}
      aria-busy={pending}
      aria-label={`Freeze the ${name.toLowerCase()}`}
      onClick={() =>
        void run(() => freezePack(item, goodUntil, qty)).then(
          (ok) =>
            ok &&
            toast("In the freezer. A cook that uses it gets a defrost reminder.", {
              action: { label: "Undo", onClick: undo },
            }),
        )
      }
      className="min-h-9 shrink-0 rounded-lg bg-sky-400/15 px-3 text-xs font-semibold text-sky-300 ring-1 ring-sky-400/30"
    >
      Freeze it
    </button>
  );
}

function StapleToggle({ item, status }: { item: string; status: "have" | "low" | "out" | null }) {
  const { pending, run } = useAction();
  return (
    <div className="flex shrink-0 gap-1" role="group" aria-label="Stock">
      {(["have", "low", "out"] as const).map((s) => (
        <button
          key={s}
          type="button"
          disabled={pending}
          aria-busy={pending}
          aria-pressed={status === s}
          onClick={() => void run(() => markStaple(item, s))}
          className={`min-h-9 rounded-lg px-2.5 text-xs ${status === s ? (s === "have" ? "bg-mint text-primary" : s === "low" ? "bg-sand text-primary" : "bg-coral text-white") : "bg-white/5 text-muted"}`}
        >
          {s === "have" ? "Have" : s === "low" ? "Low" : "Out"}
        </button>
      ))}
    </div>
  );
}

/** How fresh food keeps now, dates as YYYY-MM-DD (keepingNow in keeping.ts). */
type Keeps = {
  frozen: boolean;
  goodUntil: string;
  /** The day food taken out of the freezer is good until: the FSA's 24 hours. */
  defrosted: string;
  latest: string;
  today: string;
  /** Raw meat or fish, whose use-by is a safety date. */
  raw: boolean;
};

/**
 * The Cupboard's Edit sheet: how much is left and, for fresh food, where it is: in
 * the fridge good until a day, or in the freezer. Saving moves every pack to that.
 */
function StockForm({
  row,
  onDone,
}: {
  row: { item: string; unit: Unit; qty: number; keeping: Keeps | null };
  onDone: () => void;
}) {
  const [qty, setQty] = useState(String(Math.round(row.qty * 10) / 10));
  const k = row.keeping;
  const [frozen, setFrozen] = useState(k?.frozen ?? false);
  const [until, setUntil] = useState(k?.goodUntil ?? "");
  const { pending, run } = useAction();
  const changed = k !== null && (frozen !== k.frozen || (!frozen && until !== k.goodUntil));
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(
          () =>
            editStock(
              row.item,
              Math.max(0, Number(qty) || 0),
              changed ? (frozen ? { frozen: true } : { frozen: false, goodUntil: until }) : null,
            ),
          "Updated.",
        );
        if (ok) onDone();
      }}
    >
      <label className="block">
        <span className="field-label">How much is left ({row.unit === "each" ? "count" : row.unit})</span>
        <input
          className="field-input text-lg"
          inputMode="decimal"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
        />
      </label>
      {k && (
        <fieldset className="space-y-2">
          <legend className="field-label">Where it is</legend>
          <div className="flex gap-1 rounded-2xl bg-white/5 p-1" role="group" aria-label="Where it is">
            {(
              [
                [false, "Fridge"],
                [true, "Freezer"],
              ] as const
            ).map(([f, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={frozen === f}
                onClick={() => {
                  setFrozen(f);
                  // Out of the freezer: good for the FSA's 24 hours once defrosted.
                  if (!f && k.frozen) setUntil(k.defrosted);
                }}
                className={`min-h-10 flex-1 rounded-xl text-sm ${frozen === f ? "bg-fern font-semibold" : "text-muted"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {frozen ? (
            <p className="text-xs text-muted">Frozen food keeps: no list or plan counts it as going off.</p>
          ) : (
            <label className="block">
              <span className="field-label">Still fresh until</span>
              <input
                type="date"
                className="field-input"
                min={k.today}
                max={k.latest}
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
              <span className="mt-1 block text-xs text-muted">
                {k.frozen
                  ? "Once defrosted, the Food Standards Agency says eat it within 24 hours."
                  : k.raw
                    ? "Raw meat or fish: never past the use-by on its pack."
                    : "Still good past its date? Pick the day it lasts until."}
              </span>
            </label>
          )}
        </fieldset>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} aria-busy={pending} className="btn-life">
          Save
        </button>
        <button
          type="button"
          disabled={pending}
          aria-busy={pending}
          onClick={async () =>
            (await run(() => setStock([{ item: row.item, qty: 0, good_until: null }], "set"), "Marked as used up.")) &&
            onDone()
          }
          className="btn-soft"
        >
          Used it up
        </button>
      </div>
    </form>
  );
}

/** One cook session: when the Schedule has it, why, what it makes, and a way to move it. */
function CookSession({
  start,
  session: x,
  days,
}: {
  start: string;
  session: CookSessionRow;
  days: { date: string; label: string }[];
}) {
  const [moving, setMoving] = useState(false);
  const { pending, run } = useAction();
  return (
    <div className="space-y-2 card-life p-0">
      <div className="flex flex-wrap items-start justify-between gap-2 px-3 pt-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            {x.when} · {clockOf(x.time)}
          </p>
          {x.note && <p className={`text-xs ${x.clash ? "text-coral" : "text-muted"}`}>{x.note}</p>}
          {x.catchUp && (
            <p className="text-xs text-muted">
              Catch-up: this week was planned after its cook days had gone, so they became this one. Move it if the time
              doesn&apos;t work.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/life/cook?day=${x.date}&at=${x.start}`} className="btn-life px-3 py-1.5 text-xs">
            Open the cook
          </Link>
          <button
            type="button"
            className="btn-soft px-3 py-1.5 text-xs"
            onClick={() => setMoving((m) => !m)}
            aria-expanded={moving}
          >
            {moving ? "Cancel" : "Move"}
          </button>
        </div>
      </div>
      {moving && (
        <div className="px-3">
          <MoveWhen
            key={x.key}
            days={days}
            date={x.date}
            time={x.start}
            pending={pending}
            onMove={(date, at) =>
              void run(
                () => moveCookSession(start, { date: x.date, at: x.start }, { date, at }),
                "Moved. The Schedule and your calendar follow.",
              ).then((ok) => ok && setMoving(false))
            }
          />
        </div>
      )}
      <ul className="divide-y divide-white/5">
        {x.cooks.map((c) => (
          <li key={c.id} className="flex min-w-0 flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <Link
                href={`/life/recipes/${c.recipe}?cook=${encodeURIComponent(c.id)}`}
                className="block font-medium hover:underline"
              >
                {c.name}
              </Link>
              <p className="text-xs text-muted">
                {c.portions} portions{c.freeze ? `, ${c.freeze} to freeze` : ""}
              </p>
            </div>
            <ActionButton
              action={() => cookPlanned(start, c.id)}
              className={x.due ? "btn-life px-4 py-2" : "btn-soft"}
              done={c.freeze ? `In the fridge. Freeze ${c.freeze} once cool.` : "In the fridge."}
            >
              Cooked it
            </ActionButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

function clockOf(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
