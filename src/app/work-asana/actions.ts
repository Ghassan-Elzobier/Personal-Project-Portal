"use server";

import { requireOwner } from "@/lib/auth/access";
import * as ops from "@/lib/work/operations";

// The Work Asana page's buttons and forms. Each checks for the owner, then runs the
// shared operation, so a button and a Claude tool can never allow different things.
// Each answers only whether it worked: the page reloads its list from Asana.

const outcome = (r: ops.Result<unknown>) => (r.error !== undefined ? { error: r.error } : {});

export async function addWork(name: string, kind: string, dueOn: string, projectGid: string) {
  await requireOwner();
  return outcome(await ops.addWork({ name, kind, dueOn, projectGid }));
}

export async function setDone(gid: string, completed: boolean) {
  await requireOwner();
  return outcome(await ops.updateWork(gid, { completed: completed === true }));
}

export async function setDue(gid: string, dueOn: string) {
  await requireOwner();
  return outcome(await ops.updateWork(gid, { dueOn }));
}

export async function rename(gid: string, name: string) {
  await requireOwner();
  return outcome(await ops.updateWork(gid, { name }));
}
