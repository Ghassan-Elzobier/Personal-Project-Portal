import "server-only";
import { projectGid, timeZone, usesAsana } from "../config/env";
import { PROJECTS } from "../config/projects";
import { now as clockNow } from "../dates/clock";
import { addDays, dateIn, zonedParts } from "../dates/week";
import { asLeftover } from "../life/leftovers";
import { loadLife } from "../life/load";
import { recipe, RECIPES } from "../life/recipes";
import type { MealLog } from "../life/state";
import { mondayOf, monthStart, parseBudget, budgetView } from "../money/budget";
import { FORECAST_DAYS, forecast } from "../money/forecast";
import { paydayMoves } from "../money/moves";
import { withOngoing } from "../money/ongoing";
import { parseMoney } from "../money/state";
import { readBudget, readMoney } from "../money/store";
import { reviewsDueBy } from "../portal/attention";
import { attempt, bucketForToday, openTasks, thisWeek, today } from "../portal/data";
import { applications } from "../portal/jobs-claude";
import { loadScheduleWeek } from "../portal/schedule";
import { listSessionComments, studySnapshot } from "../tasks/tracker";
import type { LabResult, Snapshot } from "./types";

// Today's snapshot for Compass, from the same reads the Today page makes (src/app/page.tsx),
// so Compass and Today agree. It only reads. Each part is null when its read fails or
// is not set up, and the signals that need it stay quiet; nothing here throws.

/** Money as Today reads it, with the forecast and alerts its prompts use; null when Money can't be read. */
async function money(date: string): Promise<Snapshot["money"]> {
  try {
    const [budget, raw] = await Promise.all([
      readBudget(monthStart(date), mondayOf(date)),
      readMoney(monthStart(date)),
    ]);
    const data = withOngoing(parseBudget(budget), date);
    return {
      data,
      view: budgetView(data, date),
      forecast: forecast(data, date, FORECAST_DAYS, paydayMoves(data, date)),
      alerts: parseMoney(raw).alerts,
    };
  } catch {
    return null;
  }
}

/** Protein logged on each of the 14 days before today, as the weekly score counts it. */
function nutrition(meals: MealLog[], target: number | null, date: string): NonNullable<Snapshot["nutrition"]> {
  const since = addDays(date, -14);
  const days = new Map<string, number>();
  for (const m of meals) {
    if (m.day < since || m.day >= date || m.status === "skipped") continue;
    days.set(m.day, (days.get(m.day) ?? 0) + (m.protein ?? 0));
  }
  return { target, days: [...days].map(([day, protein]) => ({ day, protein })) };
}

export async function loadSnapshot(): Promise<Snapshot> {
  const date = today();
  const week = thisWeek();
  const tz = timeZone();
  const now = zonedParts(clockNow(), tz).minutes;
  const configured = PROJECTS.filter((p) => projectGid(p.key));
  // Read once: the Schedule arranges the Life plan from it too.
  const lifeLoad = loadLife();

  const [open, comments, schedule, recall, roles, life, cash] = await Promise.all([
    Promise.all(configured.map((p) => attempt(() => openTasks(p.key)))),
    attempt(() => listSessionComments(week.startsAt)),
    attempt(() => loadScheduleWeek(week, { life: lifeLoad })),
    usesAsana() ? null : attempt(() => studySnapshot()),
    // The job board is session-only; a run reads the roles' tracking fields, never an advert.
    usesAsana() ? null : applications(),
    lifeLoad,
    money(date),
  ]);

  const tasks = open.flatMap((r) => (r.ok ? r.value : []));
  const s = life.state;
  return {
    today: date,
    now,
    attention: open.every((r) => r.ok)
      ? {
          blocked: bucketForToday(tasks, date).blocked,
          reviewsDue: recall?.ok ? reviewsDueBy(recall.value.reviews, date) : 0,
          jobs:
            roles && !("error" in roles)
              ? {
                  actions: roles.live
                    .filter((r) => r.next_action && r.next_action_on)
                    .sort((a, b) => (a.next_action_on ?? "").localeCompare(b.next_action_on ?? "")),
                  unplanned: roles.needsNextStep.length,
                }
              : null,
        }
      : null,
    money: cash,
    // Without this week's session logs nothing can be called missed, so study stays quiet.
    study:
      schedule.ok && comments.ok
        ? {
            blocks: schedule.value.blocks,
            kept: {
              logs: comments.value.map((c) => ({ taskGid: c.taskGid, ...zonedParts(new Date(c.createdAt), tz) })),
              lastDay: week.end,
            },
          }
        : null,
    gym: s
      ? {
          sessions: s.sessions,
          sets: s.sets,
          lighterWeek: s.profile.gym.lighterWeek,
          missing: s.profile.gym.missing,
        }
      : null,
    leftovers: s
      ? s.open.flatMap((b) => {
          const r = recipe(b.recipe);
          return r && b.remaining > 0 ? [asLeftover(b, r)] : [];
        })
      : null,
    food: s ? { rules: s.profile.food, recipes: RECIPES } : null,
    lab: recall?.ok
      ? recall.value.benchmarks.map((b): LabResult => {
          const task = b.task_gid ? tasks.find((t) => t.gid === b.task_gid) : undefined;
          return {
            gid: b.gid,
            metric: b.metric,
            gpu: b.gpu,
            on: dateIn(new Date(b.created_at), tz),
            taskGid: b.task_gid,
            ref: task?.ref ?? null,
          };
        })
      : null,
    nutrition: s ? nutrition(s.meals, s.targets?.protein ?? null, date) : null,
  };
}
