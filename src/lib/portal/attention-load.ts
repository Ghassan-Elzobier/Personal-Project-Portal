import "server-only";
import { configProblems, usesAsana } from "../config/env";
import { projectDef, type ProjectKey } from "../config/projects";
import type { Week } from "../dates/week";
import { dueMilestones } from "../clients/clients";
import { loadClients } from "../clients/operations";
import { hubFrom, loadJobBoard } from "../jobs/load";
import { loadStudy } from "../study/load";
import { studySnapshot } from "../tasks/native";
import { listStatusUpdates, listTasks } from "../tasks/tracker";
import { loadWorkDue } from "../work/operations";
import { needsAttention, reviewsDueBy, type Attention } from "./attention";
import { calendarAttention } from "./calendar-attention";
import { attempt, bucketForToday, type Result, type TaskView } from "./data";
import type { GoogleState } from "./schedule";

// Today's Needs attention for Claude's get_today. The Today page loads the same
// sources beside the rest of its reads and calls needsAttention itself; this does
// the reads alone. A source that fails is named in errors and never fails the call.

export async function loadAttention({
  date,
  week,
  open,
  google,
}: {
  date: string;
  week: Week;
  /** Each configured project's open tasks, already read by the caller. */
  open: { key: ProjectKey; open: Result<TaskView[]> }[];
  google: GoogleState;
}): Promise<{ attention: Attention[]; errors: string[] }> {
  const studyLoad = usesAsana() ? null : loadStudy();
  const boardLoad = studyLoad && loadJobBoard(studyLoad);
  boardLoad?.catch(() => {});
  const [projects, study, overview, board, clients, work] = await Promise.all([
    Promise.all(
      open.map(async (p) => {
        const [posted, finished] = await Promise.all([
          attempt(async () => (await listStatusUpdates(p.key, week.startsAt)).length > 0),
          attempt(async () =>
            (await listTasks(p.key, { completedSince: week.startsAt })).filter(
              (t) => t.completed && t.completed_at && new Date(t.completed_at) >= week.startsAt,
            ),
          ),
        ]);
        return { title: projectDef(p.key).title, open: p.open, posted, finished };
      }),
    ),
    usesAsana() ? null : attempt(() => studySnapshot()),
    studyLoad && attempt(() => studyLoad),
    studyLoad && boardLoad
      ? studyLoad.then(
          () => attempt(() => boardLoad),
          () => null,
        )
      : null,
    loadClients(),
    loadWorkDue(),
  ]);
  const errors: string[] = [];
  if (study && !study.ok) errors.push(`Recall cards: ${study.error}`);
  if (overview && !overview.ok) errors.push(`Study: ${overview.error}`);
  if (board && !board.ok) errors.push(`Job hunt: ${board.error}`);
  if (clients.error !== undefined) errors.push(`Clients: ${clients.error}`);
  const tasks = open.flatMap((p) => (p.open.ok ? p.open.value : []));
  const attention = needsAttention({
    date,
    problems: configProblems(),
    projects,
    calendar: calendarAttention(google),
    blocked: bucketForToday(tasks, date).blocked,
    reviewsDue: study?.ok ? reviewsDueBy(study.value.reviews, date) : 0,
    jobs: overview?.ok && board?.ok ? hubFrom(board.value, overview.value) : null,
    milestones: clients.error === undefined ? dueMilestones(clients.data, date) : [],
    work: work ?? [],
  });
  return { attention, errors };
}
