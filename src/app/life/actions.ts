"use server";

import { requireOwner } from "@/lib/auth/access";
import type { Tag } from "@/lib/life/allergens";
import type { PackUnit } from "@/lib/life/ingredients";
import type { Keeping } from "@/lib/life/keeping";
import type { Slot } from "@/lib/life/nutrition";
import { isOtherSize, type OtherSize } from "@/lib/life/other-meal";
import * as ops from "@/lib/portal/life";
import type { LifeProfile } from "@/lib/life/profile";

// The Life pages' buttons. Each checks for the owner, then runs the shared operation.

export async function saveProfile(profile: LifeProfile) {
  await requireOwner();
  return ops.saveProfile(profile);
}

export async function logWeight(day: string, kg: number | null) {
  await requireOwner();
  return ops.logWeight(day, kg);
}

export async function applyAdjustment() {
  await requireOwner();
  return ops.applyAdjustment();
}

export async function planWeek(start?: string, mode?: "batch" | "fresh", cheaper?: boolean) {
  await requireOwner();
  return ops.planWeek(start, mode === "batch" || mode === "fresh" ? mode : undefined, cheaper === true);
}

export async function swapCook(start: string, cookId: string, recipe: string) {
  await requireOwner();
  return ops.swapCook(start, cookId, recipe);
}

export async function removeCook(start: string, cookId: string) {
  await requireOwner();
  return ops.removeCook(start, cookId);
}

export async function setCookPortions(start: string, cookId: string, portions: number | null) {
  await requireOwner();
  return ops.setCookPortions(start, cookId, portions);
}

export async function moveCookSession(
  start: string,
  from: { date: string; at: number },
  to: { date: string; at: number },
) {
  await requireOwner();
  return ops.moveCookSession(start, from, to);
}

export async function moveShop(start: string, tripId: string, to: { date: string; at: number }) {
  await requireOwner();
  return ops.moveShop(start, tripId, to);
}

export async function undoShopMove(start: string) {
  await requireOwner();
  return ops.undoShopMove(start);
}

export async function setDaily(start: string, slot: "breakfast" | "shake", recipe: string) {
  await requireOwner();
  return ops.setDaily(start, slot, recipe);
}

export async function setOut(start: string, id: string, out: boolean) {
  await requireOwner();
  return ops.setOut(start, id, out);
}

export async function setFresh(start: string, date: string, slot: Slot, recipe: string | null) {
  await requireOwner();
  return ops.setFresh(start, date, slot, recipe);
}

export async function logMeal(
  day: string,
  slot: Slot,
  status: "eaten" | "skipped" | "swapped" | null,
  size?: OtherSize,
  from?: string,
) {
  await requireOwner();
  return ops.logMeal(
    day,
    slot,
    status,
    isOtherSize(size) ? size : "about",
    typeof from === "string" ? from : undefined,
  );
}

export async function logPastAsEaten() {
  await requireOwner();
  return ops.logPastAsEaten();
}

export async function setRecipePref(recipe: string, kind: "hidden" | "favourites", on: boolean) {
  await requireOwner();
  return ops.setRecipePref(recipe, kind, on);
}

export async function rate(recipe: string, stars: number | null, note?: string) {
  await requireOwner();
  return ops.rate(recipe, stars, note);
}

export async function cookPlanned(start: string, cookId: string) {
  await requireOwner();
  return ops.cookPlanned(start, cookId);
}

export async function cookExtra(recipe: string, portions: number) {
  await requireOwner();
  return ops.cookExtra(recipe, portions);
}

export async function uncook(batch: string) {
  await requireOwner();
  return ops.uncook(batch);
}

export async function setBatch(batch: string, remaining: number | null, location: "fridge" | "freezer" | null) {
  await requireOwner();
  return ops.setBatch(batch, remaining, location);
}

export async function setBatchFineUntil(batch: string, until: string | null) {
  await requireOwner();
  return ops.setBatchFineUntil(batch, until);
}

export async function setStock(
  changes: { item: string; qty?: number; status?: "have" | "low" | "out" | null; good_until?: string | null }[],
  mode: "add" | "set",
) {
  await requireOwner();
  return ops.setStock(changes, mode);
}

export async function freezePack(item: string, goodUntil: string, qty: number, undo = false) {
  await requireOwner();
  return ops.freezePack(item, goodUntil, qty, undo === true);
}

export async function editStock(item: string, qty: number, keeping: Keeping | null) {
  await requireOwner();
  return ops.editStock(item, qty, keeping);
}

export async function markStaple(item: string, status: "have" | "low" | "out") {
  await requireOwner();
  return ops.markStaple(item, status);
}

export async function markOrdered(start: string, ordered: boolean, pence: number | null = null) {
  await requireOwner();
  return ops.markOrdered(start, ordered, pence);
}

export async function confirmDelivery(start: string, got: string[]) {
  await requireOwner();
  return ops.confirmDelivery(start, got);
}

export async function undoDelivery(start: string) {
  await requireOwner();
  return ops.undoDelivery(start);
}

export async function confirmTrip(start: string, tripId: string, got: string[]) {
  await requireOwner();
  return ops.confirmTrip(start, tripId, got);
}

export async function tickShop(
  start: string,
  tripId: string | null,
  ticked: string[],
  missing: string[],
  via?: "store" | "online",
) {
  await requireOwner();
  return ops.tickShop(start, tripId, ticked, missing, via);
}

export async function undoTrip(start: string, tripId: string) {
  await requireOwner();
  return ops.undoTrip(start, tripId);
}

export async function saveProduct(input: {
  item: string;
  url: string;
  name: string;
  packQty: number;
  packUnit: PackUnit;
  pence: number | null;
  checked: Tag[];
  wasUrl?: string | null;
}) {
  await requireOwner();
  return ops.saveProduct(input);
}

export async function removeProduct(item: string, url: string) {
  await requireOwner();
  return ops.removeProduct(item, url);
}

export async function logSet(input: {
  day: string;
  workout: string;
  exercise: string;
  position: number;
  kg: number | null;
  reps: number | null;
  rir: number | null;
}) {
  await requireOwner();
  return ops.logSet(input);
}

export async function gymSession(input: {
  day: string;
  workout: string;
  finished?: boolean;
  feel?: number | null;
  notes?: string | null;
  remove?: boolean;
}) {
  await requireOwner();
  return ops.gymSession(input);
}

export async function syncLifeCalendar() {
  await requireOwner();
  return ops.syncLifeCalendar();
}

export async function setLighterWeek(day: string | null) {
  await requireOwner();
  return ops.setLighterWeek(typeof day === "string" ? day : null);
}
