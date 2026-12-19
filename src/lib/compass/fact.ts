// A remembered fact as /compass/memory shows it. No imports, so the page's client
// component can use it without pulling Compass's engine (memory.ts, compose.ts and the
// signals) into the phone's bundle; client-imports.test.ts keeps it that way.

export const FACT_MAX = 160;

/** A remembered fact, as the page and a run read it. */
export type Remembered = {
  id: number;
  evidenceKey: string;
  fact: string;
  source: string;
  expiresOn: string;
  edited: boolean;
};
