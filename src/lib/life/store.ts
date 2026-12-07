import "server-only";
import { rpcAsCaller } from "../supabase/caller";
import type { Tag } from "./allergens";
import { INGREDIENTS, type PackUnit } from "./ingredients";
import { savedPack } from "./pack";
import type { Slot } from "./nutrition";
import type { WeekPlan } from "./planner";
import { withPacks, type Product, type StockRow } from "./shopping";
import type { Batch, LifeRaw, MealLog } from "./state";
import type { Todo } from "./todos/todos";

// The Life tables, through their RPCs (supabase/migrations/20261112120000_life.sql).
// Browser calls use the session; connector calls prove themselves with their token.

export class LifeError extends Error {}

const READABLE = new Set(["42501", "P0002", "22023"]);

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await rpcAsCaller(name, args);
  if (error) {
    if (error.code === "PGRST202")
      throw new LifeError("The Life tables are not in the database yet. Run the latest migration.");
    if (!READABLE.has(error.code)) console.error(name, error.code, error.message);
    throw new LifeError(
      READABLE.has(error.code)
        ? error.message
        : ["23514", "22P02", "22007", "22008"].includes(error.code)
          ? "Those values are not valid."
          : "The database did not answer. Try again in a minute.",
    );
  }
  return data as T;
}

type Row = Record<string, unknown>;
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function readLife(since: string): Promise<LifeRaw> {
  const raw = await rpc<Record<string, Row[] | Row | null>>("life_read", { p_since: since });
  const list = (k: string) => (Array.isArray(raw[k]) ? (raw[k] as Row[]) : []);
  return {
    profile: raw.profile,
    weights: list("weights").map((w) => ({ day: String(w.day), kg: Number(w.kg) })),
    plans: list("plans").map((p) => ({ start: String(p.start), data: p.data as WeekPlan })),
    meals: list("meals").map((m) => ({
      day: String(m.day),
      slot: m.slot as Slot,
      status: m.status as MealLog["status"],
      recipe: (m.recipe as string) ?? null,
      batchGid: (m.batch_gid as string) ?? null,
      kcal: n(m.kcal),
      protein: n(m.protein),
      note: (m.note as string) ?? null,
    })),
    batches: list("batches").map((b) => ({
      gid: String(b.gid),
      recipe: String(b.recipe),
      cookedOn: String(b.cooked_on),
      portions: Number(b.portions),
      remaining: Number(b.remaining),
      scale: Number(b.scale),
      location: b.location as Batch["location"],
      planStart: (b.plan_start as string) ?? null,
      cookId: (b.cook_id as string) ?? null,
      fineUntil: (b.fine_until as string) ?? null,
    })),
    ratings: list("ratings").map((r) => ({
      recipe: String(r.recipe),
      stars: Number(r.stars),
      note: (r.note as string) ?? null,
    })),
    lastHad: (raw.last_had as Record<string, string>) ?? {},
    stock: stockRows(list("stock"), raw.packs === undefined ? null : list("packs")),
    products: list("products").map((p) => {
      const item = INGREDIENTS.get(String(p.item));
      const saved = { url: String(p.url), packQty: Number(p.pack_qty), packUnit: p.pack_unit as PackUnit };
      // Garlic saved as its link's count in cloves ("x4" as 4) is counted as the bulbs it is.
      const pack = item ? savedPack(item, saved) : { qty: saved.packQty, unit: saved.packUnit };
      return {
        item: String(p.item),
        url: saved.url,
        name: String(p.name),
        packQty: pack.qty,
        packUnit: pack.unit,
        pence: n(p.pence),
        checked: (p.checked as Tag[]) ?? [],
      };
    }),
    sessions: list("sessions").map((s) => ({
      day: String(s.day),
      workout: String(s.workout),
      finished: Boolean(s.finished),
      feel: n(s.feel),
      notes: String(s.notes ?? ""),
    })),
    sets: list("sets").map((s) => ({
      day: String(s.day),
      workout: String(s.workout),
      exercise: String(s.exercise),
      position: Number(s.position),
      kg: n(s.kg),
      reps: n(s.reps),
      rir: n(s.rir),
    })),
  };
}

/**
 * Each item once, with its packs (each with its own date) when the database lists
 * them (supabase/migrations/20261206123000_life_kitchen_packs.sql).
 */
function stockRows(items: Row[], packs: Row[] | null): StockRow[] {
  return items.map((s) => {
    const row: StockRow = {
      item: String(s.item),
      qty: Number(s.qty),
      status: (s.status as StockRow["status"]) ?? null,
      goodUntil: (s.good_until as string) ?? null,
    };
    if (!packs) return row;
    return withPacks(
      { ...row, packs: [] },
      packs
        .filter((p) => p.item === s.item)
        .map((p) => ({ qty: Number(p.qty), goodUntil: (p.good_until as string) ?? null })),
    );
  });
}

export const saveProfile = (data: unknown) => rpc<void>("life_save_profile", { p_data: data });
export const logWeight = (day: string, kg: number | null) => rpc<void>("life_log_weight", { p_day: day, p_kg: kg });
export const savePlan = (start: string, data: WeekPlan | null) =>
  rpc<void>("life_save_plan", { p_start: start, p_data: data });
export const rate = (recipe: string, stars: number | null, note?: string) =>
  rpc<void>("life_rate", { p_recipe: recipe, p_stars: stars, p_note: note ?? null });

export const logMeal = (m: {
  day: string;
  slot: Slot;
  status: MealLog["status"] | null;
  recipe?: string | null;
  batch?: string | null;
  kcal?: number | null;
  protein?: number | null;
  note?: string | null;
}) =>
  rpc<void>("life_log_meal", {
    p_day: m.day,
    p_slot: m.slot,
    p_status: m.status,
    p_recipe: m.recipe ?? null,
    p_batch: m.batch ?? null,
    p_kcal: m.kcal ?? null,
    p_protein: m.protein ?? null,
    p_note: m.note ?? null,
  });

export const cook = (c: {
  recipe: string;
  day: string;
  portions: number;
  scale: number;
  freeze: number;
  used: { item: string; qty: number; good_until?: string | null }[];
  planStart?: string | null;
  cookId?: string | null;
}) =>
  rpc<string>("life_cook", {
    p_recipe: c.recipe,
    p_day: c.day,
    p_portions: c.portions,
    p_scale: c.scale,
    p_freeze: c.freeze,
    p_used: c.used,
    p_plan_start: c.planStart ?? null,
    p_cook_id: c.cookId ?? null,
  });

export const uncook = (batch: string) => rpc<void>("life_uncook", { p_batch: batch });
export const setBatch = (batch: string, remaining: number | null, location: "fridge" | "freezer" | null) =>
  rpc<void>("life_set_batch", { p_batch: batch, p_remaining: remaining, p_location: location });
export const setBatchFineUntil = (batch: string, until: string | null) =>
  rpc<void>("life_set_batch_fine_until", { p_batch: batch, p_until: until });
export const changeStock = (
  changes: { item: string; qty?: number; status?: StockRow["status"]; good_until?: string | null }[],
  mode: "add" | "set",
) => rpc<void>("life_stock", { p_changes: changes, p_mode: mode });

export type StockStep = { mode: "add" | "set"; changes: Parameters<typeof changeStock>[0] };

/**
 * Lands a shop (or takes one back out) in one step: the stock changes in order,
 * then the week's plan. `trip` names a fresh week's shop; none is the batch week's.
 * The database refuses a shop already in, or an undo of one that is not.
 */
export const landShop = (start: string, steps: StockStep[], plan: WeekPlan, trip: string | null = null) =>
  rpc<void>("life_land_shop", {
    p_start: start,
    p_steps: steps.filter((s) => s.changes.length),
    p_plan: plan,
    p_trip: trip,
  });

/** Saves one of an ingredient's products, replacing the one at `wasUrl` (the one being edited). */
export const saveProduct = (p: Product, wasUrl: string | null) =>
  rpc<void>("life_save_product_size", {
    p_item: p.item,
    p_was_url: wasUrl,
    p_url: p.url,
    p_name: p.name,
    p_pack_qty: p.packQty,
    p_pack_unit: p.packUnit,
    p_pence: p.pence,
    p_checked: p.checked,
  });
/** Forgets one of an ingredient's products; its other sizes stay. */
export const removeProduct = (item: string, url: string) =>
  rpc<void>("life_save_product_size", { p_item: item, p_was_url: url, p_url: null });

export const logSet = (s: {
  day: string;
  workout: string;
  exercise: string;
  position: number;
  kg: number | null;
  reps: number | null;
  rir: number | null;
}) =>
  rpc<void>("gym_log_set", {
    p_day: s.day,
    p_workout: s.workout,
    p_exercise: s.exercise,
    p_position: s.position,
    p_kg: s.kg,
    p_reps: s.reps,
    p_rir: s.rir,
  });

export const gymSession = (s: {
  day: string;
  workout: string;
  finished?: boolean;
  feel?: number | null;
  notes?: string | null;
  remove?: boolean;
}) =>
  rpc<void>("gym_session", {
    p_day: s.day,
    p_workout: s.workout,
    p_finished: s.finished ?? false,
    p_feel: s.feel ?? null,
    p_notes: s.notes ?? null,
    p_delete: s.remove ?? false,
  });

// To-dos (20261125134804_life_todos.sql). Each change answers with the to-do as saved.

const todoOf = (r: Row): Todo => ({
  gid: String(r.gid),
  title: String(r.title),
  dueOn: (r.due_on as string) ?? null,
  doneAt: (r.done_at as string) ?? null,
});

/** Every open to-do, and those ticked off since `doneSince` (an instant, ISO). */
export const readTodos = async (doneSince: string) =>
  ((await rpc<Row[] | null>("life_read_todos", { p_done_since: doneSince })) ?? []).map(todoOf);
export const addTodo = async (title: string, dueOn: string | null) =>
  todoOf(await rpc<Row>("life_add_todo", { p_title: title, p_due_on: dueOn }));
/** Only the keys given change: title, due_on (null clears it) and done. */
export const setTodo = async (gid: string, changes: { title?: string; due_on?: string | null; done?: boolean }) =>
  todoOf(await rpc<Row>("life_set_todo", { p_gid: gid, p_changes: changes }));
export const removeTodo = async (gid: string) => todoOf(await rpc<Row>("life_remove_todo", { p_gid: gid }));
