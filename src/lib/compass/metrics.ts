// Compass's scrubbed counts, as R&D and the factory's metrics read them
// (public.compass_metrics, supabase/migrations/20261208200000_compass_metrics.sql).
// Counts per signal id and the composer's month, nothing else: parseMetrics keeps
// only whole numbers and kebab-case ids, so even a changed RPC cannot carry card
// text into an R&D brief. Pure, so it is tested; the I/O is scripts/compass-metrics.mjs.

export type SignalCounts = {
  signalId: string;
  shown: number;
  acted: number;
  snoozed: number;
  dismissed: number;
  lessLikeThis: number;
  /** Closed by a run because their reason had passed: done another way, not ignored. */
  settled: number;
  reasons: { notUseful: number; wrong: number; badTiming: number; other: number };
};

export type CompassMetrics = {
  days: number;
  signals: SignalCounts[];
  monthSpendUsd: number;
  monthModelRuns: number;
  monthCodeRuns: number;
};

/** R&D's window, and /improve-factory's: four weeks. */
export const METRICS_DAYS = 28;
/** A signal acted on less often than this over four weeks is one to retire. */
export const RETIRE_BELOW = 0.15;
/** Fewer cards than this in the window say too little to retire a signal on. */
export const RETIRE_MIN_SHOWN = 4;

const SIGNAL_ID = /^[a-z0-9-]{1,60}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);

/** The RPC's answer, kept to counts and signal ids. Null when it is not the shape. */
export function parseMetrics(raw: unknown): CompassMetrics | null {
  if (!isRecord(raw) || !Array.isArray(raw.signals)) return null;
  const spend = Number(raw.month_spend_usd);
  const signals = raw.signals
    .filter((s): s is Record<string, unknown> => isRecord(s) && typeof s.signal_id === "string")
    .filter((s) => SIGNAL_ID.test(s.signal_id as string))
    .map((s) => {
      const r = isRecord(s.reasons) ? s.reasons : {};
      return {
        signalId: s.signal_id as string,
        shown: count(s.shown),
        acted: count(s.acted),
        snoozed: count(s.snoozed),
        dismissed: count(s.dismissed),
        lessLikeThis: count(s.less_like_this),
        settled: count(s.settled),
        reasons: {
          notUseful: count(r.not_useful),
          wrong: count(r.wrong),
          badTiming: count(r.bad_timing),
          other: count(r.other),
        },
      };
    })
    .sort((a, b) => a.signalId.localeCompare(b.signalId));
  return {
    days: count(raw.days) || METRICS_DAYS,
    signals,
    monthSpendUsd: Number.isFinite(spend) && spend >= 0 ? Math.round(spend * 100) / 100 : 0,
    monthModelRuns: count(raw.month_model_runs),
    monthCodeRuns: count(raw.month_code_runs),
  };
}

const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round(100 * share(part, whole))}%` : "–");

/** Acted on, and dismissed (with "less like this"), as shares of the cards shown. */
export function rates(s: Pick<SignalCounts, "shown" | "acted" | "dismissed" | "lessLikeThis">) {
  return { acted: share(s.acted, s.shown), dismissed: share(s.dismissed + s.lessLikeThis, s.shown) };
}

/** Every signal together. */
export function totals(m: CompassMetrics): Pick<SignalCounts, "shown" | "acted" | "dismissed" | "lessLikeThis"> {
  const sum = (k: "shown" | "acted" | "dismissed" | "lessLikeThis") => m.signals.reduce((n, s) => n + s[k], 0);
  return { shown: sum("shown"), acted: sum("acted"), dismissed: sum("dismissed"), lessLikeThis: sum("lessLikeThis") };
}

/**
 * Signals acted on under 15% of the time over four weeks, with enough cards to say so.
 * A settled card was done another way, so it is left out of the cards shown.
 */
export function retireCandidates(m: CompassMetrics): SignalCounts[] {
  if (m.days < METRICS_DAYS) return [];
  return m.signals
    .map((s) => ({ s, left: { ...s, shown: Math.max(0, s.shown - s.settled) } }))
    .filter(({ left }) => left.shown >= RETIRE_MIN_SHOWN && rates(left).acted < RETIRE_BELOW)
    .map(({ s }) => s);
}

/** One line on the cards settled, by signal; null when none was. */
export function settledLine(m: CompassMetrics): string | null {
  const some = m.signals.filter((s) => s.settled > 0);
  if (some.length === 0) return null;
  return (
    `Settled (closed by a run once their signal no longer saw a reason for them, as when done from another page; ` +
    `left out of the retire rule): ${some.map((s) => `\`${s.signalId}\` ${s.settled} of ${s.shown}`).join(", ")}.`
  );
}

/** What the brief and the metrics say when the counts are not connected or could not be read. */
export const NOT_CONNECTED =
  "Compass counts aren't connected: the COMPASS_METRICS_KEY secret is not set (the owner makes the key on /compass).";

/** The counts as a Markdown table, one row a signal, then the composer's month. */
export function metricsTable(m: CompassMetrics): string[] {
  const all = totals(m);
  const retire = new Set(retireCandidates(m).map((s) => s.signalId));
  return [
    `Cards made in the last ${m.days} days, by signal id (\`docs/compass/signals.md\`), and what became of them. ` +
      `Acted and dismissed are shares of the cards shown; † marks a signal acted on under ${RETIRE_BELOW * 100}% of the time.`,
    "",
    "| Signal | Shown | Acted | Snoozed | Dismissed | Less like this | Not useful / Wrong / Bad timing / Other | Acted % | Dismissed % |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...m.signals.map(
      (s) =>
        `| \`${s.signalId}\`${retire.has(s.signalId) ? " †" : ""} | ${s.shown} | ${s.acted} | ${s.snoozed} | ${s.dismissed} | ${s.lessLikeThis} | ` +
        `${s.reasons.notUseful} / ${s.reasons.wrong} / ${s.reasons.badTiming} / ${s.reasons.other} | ` +
        `${percent(s.acted, s.shown)} | ${percent(s.dismissed + s.lessLikeThis, s.shown)} |`,
    ),
    `| All | ${all.shown} | ${all.acted} | – | ${all.dismissed} | ${all.lessLikeThis} | – | ${percent(all.acted, all.shown)} | ` +
      `${percent(all.dismissed + all.lessLikeThis, all.shown)} |`,
    "",
    `The composer this month: $${m.monthSpendUsd.toFixed(2)} of its $20 cap; ${m.monthModelRuns} runs used Claude's cards, ` +
      `${m.monthCodeRuns} fell back to the code's (a run that never asked Claude is not counted).`,
  ];
}

/** What `npm run factory:metrics` prints below its row: rates per signal, and which to retire. */
export function compassReport(m: CompassMetrics | null, problem?: string): string[] {
  const head = "Compass (the owner's counts: read them, never commit them)";
  if (!m) return [head, problem ?? NOT_CONNECTED];
  const all = totals(m);
  const retire = retireCandidates(m);
  const settled = settledLine(m);
  return [
    head,
    `Over ${m.days} days: ${all.shown} cards, acceptance ${percent(all.acted, all.shown)}, ` +
      `dismissed ${percent(all.dismissed + all.lessLikeThis, all.shown)}.`,
    ...m.signals.map(
      (s) =>
        `- ${s.signalId}: ${s.shown} shown, acceptance ${percent(s.acted, s.shown)}, ` +
        `dismissed ${percent(s.dismissed + s.lessLikeThis, s.shown)}`,
    ),
    ...(settled ? [settled] : []),
    retire.length
      ? `To retire (acted on under ${RETIRE_BELOW * 100}% over four weeks): ${retire.map((s) => s.signalId).join(", ")}.`
      : `No signal is acted on under ${RETIRE_BELOW * 100}% over four weeks.`,
  ];
}

/** The brief's section on the `compass` focus. */
export function briefSection(m: CompassMetrics | null, problem?: string): string[] {
  const settled = m && settledLine(m);
  return [
    "## Compass's counts",
    "",
    ...(m
      ? [
          ...metricsTable(m),
          ...(settled ? ["", settled] : []),
          "",
          "These are counts only, by design: R&D never sees card text, reasons in the owner's words or times. " +
            "Reason from the signals' code and these numbers, and never ask for more.",
        ]
      : [problem ?? NOT_CONNECTED, "Research from the code and `docs/compass/signals.md` alone this time."]),
    "",
  ];
}

// A card as stored, or quoted from the page: what R&D must never pass on. A card's
// fields with a value written out after them (code such as `evidenceIds: [p.key]`
// passes), and a card's words quoted as what it said.
const CARD_FIELDS =
  /(?:"(?:text|why)"|\b(?:evidence_ids|evidenceIds|action_args|actionArgs|dedupe)\b"?)\s*[:=]\s*(?:"|[{[]\s*")/;
const CARD_QUOTE = /\bcards?\b[^\n"“”]{0,60}\b(?:said|says|read|reads|wrote|writes|worded|asked|asks)\b[\s:,]*["“‘]/i;

/** Whether a text looks as if it holds a Compass card's own words or fields. */
export function cardTextIn(text: string): boolean {
  return CARD_FIELDS.test(text) || CARD_QUOTE.test(text);
}

// ---------------------------------------------------------------------------
// Push (supabase/migrations/20261208230000_compass_push.sql): how often the owner
// turned Compass's push on and off (the opt-outs), and how many pushes went out, over
// the same window. Counts only. compass_metrics adds them when asked with p_push.
// ---------------------------------------------------------------------------

export type PushCounts = { turnedOn: number; turnedOff: number; sent: number };

/** The answer's push counts, or null when it has none (an older database, or not asked). */
export function parsePushCounts(raw: unknown): PushCounts | null {
  if (!isRecord(raw) || !isRecord(raw.push)) return null;
  return { turnedOn: count(raw.push.turned_on), turnedOff: count(raw.push.turned_off), sent: count(raw.push.sent) };
}

/** One line on push for the brief and the factory's metrics. */
export function pushLine(p: PushCounts | null, days = METRICS_DAYS): string {
  if (!p) return "Push: no counts (the database has not been asked for them yet).";
  return (
    `Push over ${days} days: ${p.sent} sent; turned on ${p.turnedOn} time${p.turnedOn === 1 ? "" : "s"}, ` +
    `turned off ${p.turnedOff} time${p.turnedOff === 1 ? "" : "s"} (opt-outs).`
  );
}
