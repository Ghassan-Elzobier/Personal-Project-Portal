// The watches the owner picks from on /compass/memory. No imports, so the page's client
// component can use it without pulling Compass's engine (watches.ts, collect.ts and the
// signals) into the phone's bundle; client-imports.test.ts keeps it that way.

export type WatchKind = "protein-low" | "no-gym" | "recall-ready";
export type Watch = { kind: WatchKind; threshold: number };

export type WatchDef = {
  kind: WatchKind;
  /** How the page names it, with the number in braces. */
  label: string;
  /** The numbers the owner picks from. */
  choices: readonly number[];
  standard: number;
};

/** The short list the owner picks from, in the page's order. */
export const WATCHES: readonly WatchDef[] = [
  { kind: "protein-low", label: "Protein under target {n} days running", choices: [2, 3, 4, 5, 7], standard: 3 },
  { kind: "no-gym", label: "No gym session for {n} days", choices: [3, 4, 5, 7, 10, 14], standard: 5 },
  { kind: "recall-ready", label: "{n} or more recall cards ready", choices: [10, 20, 30, 50, 100], standard: 20 },
];
