// Which claims bear on a unit, and finding claims by words. Claims are the
// owner's own wording of what was taught; the book's text never goes in them.

type Row = { unit: { ref: string; needs?: string[] }; task: { gid: string } };

/**
 * The task gids whose claims matter for a unit: its own, and those of the
 * units it needs, since a lesson builds on what was held before it.
 */
export function unitScope(rows: Row[], taskGid: string): string[] {
  const row = rows.find((r) => r.task.gid === taskGid);
  if (!row) return [taskGid];
  const needed = (row.unit.needs ?? []).flatMap((ref) => rows.find((r) => r.unit.ref === ref)?.task.gid ?? []);
  return [...new Set([taskGid, ...needed])];
}

export type Claim = { gid: string; name: string; statement: string };

/** Claims containing every word, in name or statement, ignoring case. No words means all of them. */
export function searchClaims<T extends Claim>(claims: T[], words: string): T[] {
  const terms = words.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return claims;
  return claims.filter((c) => {
    const text = `${c.name} ${c.statement}`.toLowerCase();
    return terms.every((t) => text.includes(t));
  });
}

type LessonClaim = Claim & { task_gid?: string | null; session_gid?: string | null };

/** Lessons oldest first, each holding its claims in the order given. */
function byLesson<T extends LessonClaim>(claims: T[]): T[][] {
  const lessons = new Map<string, T[]>();
  for (const c of claims) {
    const key = c.session_gid ?? "";
    lessons.set(key, [...(lessons.get(key) ?? []), c]);
  }
  return [...lessons.entries()].sort(([a], [b]) => Number(a || 0) - Number(b || 0)).map(([, list]) => list);
}

/** Up to `limit` claims, one per lesson per round, oldest lesson first, so every lesson gets a turn. */
function roundRobin<T extends LessonClaim>(claims: T[], limit: number): T[] {
  const lessons = byLesson(claims);
  const picked: T[] = [];
  for (let round = 0; picked.length < limit && lessons.some((l) => round < l.length); round++)
    for (const lesson of lessons) {
      if (picked.length >= limit) break;
      if (round < lesson.length) picked.push(lesson[round]);
    }
  return picked;
}

/**
 * The claims a practice session draws on: mixed across lessons, so lessons taught
 * long ago keep coming back instead of dropping out behind the newest ones. With a
 * focus (a unit's scope of task gids) the focus keeps half the slots and the other
 * lessons share the rest; slots the other lessons cannot fill go back to the focus.
 */
export function practiceClaims<T extends LessonClaim>(
  claims: T[],
  { focus = null, limit = 60 }: { focus?: string[] | null; limit?: number } = {},
): T[] {
  if (!focus) return roundRobin(claims, limit);
  const inFocus = new Set(focus);
  const own = claims.filter((c) => c.task_gid != null && inFocus.has(c.task_gid));
  const others = claims.filter((c) => !(c.task_gid != null && inFocus.has(c.task_gid)));
  const mixed = roundRobin(others, limit - Math.min(own.length, Math.floor(limit / 2)));
  return [...roundRobin(own, limit - mixed.length), ...mixed];
}

/**
 * The claims tutor_start hands Claude. A lesson gets the newest of its unit's
 * claims; practice gets a mix across all lessons, each marked with its lesson.
 */
export function heldClaims(
  kind: "teach" | "practice",
  claims: LessonClaim[],
  focus: string[] | null,
): { gid: string; name: string; statement: string; lesson?: string | null }[] {
  if (kind === "teach") return claims.slice(-60).map((c) => ({ gid: c.gid, name: c.name, statement: c.statement }));
  return practiceClaims(claims, { focus }).map((c) => ({
    gid: c.gid,
    name: c.name,
    statement: c.statement,
    lesson: c.session_gid ?? null,
  }));
}
