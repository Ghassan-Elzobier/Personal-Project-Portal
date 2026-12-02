// The prompts the owner pastes into the Claude app to start a tutor session.
// They carry only a unit's name and task number; tutor_start does the rest.

type Unit = { name: string; taskGid: string };

/** Starts a lesson on one unit. */
export function teachPrompt(unit: Unit): string {
  return `Teach me "${unit.name}" with the portal tutor (task ${unit.taskGid}).`;
}

/**
 * Starts a practice session: problems not seen before, mixed across lessons.
 * With a unit it centres on that unit; without one it mixes everything taught.
 */
export function practicePrompt(unit?: Unit): string {
  return unit
    ? `Give me a practice session with the portal tutor on "${unit.name}" (task ${unit.taskGid}): problems I haven't seen, mixed with earlier lessons.`
    : "Give me a practice session with the portal tutor: new problems mixed across my lessons so far.";
}
