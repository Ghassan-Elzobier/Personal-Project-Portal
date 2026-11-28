import { arc, pie } from "d3-shape";

// A donut of shares (where the pay goes), drawn on the server, with its legend. Slices
// run clockwise from the top in the order given (largest first), each numbered on the
// ring and in the legend, so colour is never the only way to tell them apart. A slice
// that groups several things opens in the legend to list them (as a Fold does).
//
// Hues come in a fixed order; a slice can name its own (`tone`) so it keeps its colour
// when others come and go, and "Other" is always grey.

export type DonutSlice = {
  key: string;
  name: string;
  /** Whole percentages, adding up to 100 across the slices. */
  percent: number;
  /** What it comes to, said beside the share ("£420.00 a month"). */
  value: string;
  /** A fixed hue for it, from TONES; otherwise the next in order. */
  tone?: Tone;
  /** What a grouped slice holds, each with its value. */
  items?: { name: string; value: string }[];
};

export const TONES = ["mint", "lilac", "sand", "aqua", "orchid", "orange", "lavender"] as const;
type Tone = (typeof TONES)[number] | "grey";

const fill = (tone: Tone) => (tone === "grey" ? "var(--color-faint)" : `var(--color-${tone})`);

/** Each slice's hue: its own, grey for Other, or the next not yet taken, in order. */
function tones(slices: DonutSlice[]): Tone[] {
  const taken = new Set(slices.map((s) => s.tone).filter(Boolean));
  const free = TONES.filter((t) => !taken.has(t));
  let i = 0;
  return slices.map((s) => s.tone ?? (s.key === "other" ? "grey" : (free[i++ % free.length] ?? "grey")));
}

const SIZE = 160;
const OUTER = 78;
const INNER = 50;

export function Donut({
  slices,
  label,
  centre,
  centreNote,
}: {
  slices: DonutSlice[];
  /** Says the whole chart in words, for a screen reader. */
  label: string;
  /** Big text in the hole ("£2,000"), and a line under it ("a month"). */
  centre?: string;
  centreNote?: string;
}) {
  const shown = slices.filter((s) => s.percent > 0);
  if (!shown.length) return null;
  const hue = tones(shown);
  const arcs = pie<DonutSlice>()
    .sort(null)
    .value((s) => s.percent)
    .padAngle(shown.length > 1 ? 0.025 : 0)(shown);
  const draw = arc<(typeof arcs)[number]>().innerRadius(INNER).outerRadius(OUTER).cornerRadius(2);
  const middle = arc<(typeof arcs)[number]>()
    .innerRadius((INNER + OUTER) / 2)
    .outerRadius((INNER + OUTER) / 2);
  return (
    <figure className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <svg
        viewBox={`${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}`}
        className="mx-auto size-40"
        role="img"
        aria-label={label}
      >
        {arcs.map((a, i) => (
          <path key={a.data.key} d={draw(a) ?? ""} fill={fill(hue[i])} />
        ))}
        {arcs.map((a, i) => {
          // Numbers only where the slice has room for them.
          if (a.endAngle - a.startAngle < 0.32) return null;
          const [x, y] = middle.centroid(a);
          return (
            <text
              key={a.data.key}
              x={x}
              y={y}
              dy="0.35em"
              textAnchor="middle"
              className="text-xs font-semibold"
              fill="var(--color-moss)"
            >
              {i + 1}
            </text>
          );
        })}
        {centre && (
          <text
            y={centreNote ? -2 : 0}
            dy={centreNote ? 0 : "0.35em"}
            textAnchor="middle"
            className="fill-bright text-sm font-semibold"
          >
            {centre}
          </text>
        )}
        {centreNote && (
          <text y={14} textAnchor="middle" className="fill-muted text-xs">
            {centreNote}
          </text>
        )}
      </svg>
      <ol className="min-w-0 space-y-0.5 text-sm" aria-label="What each slice is">
        {shown.map((s, i) => {
          const row = (
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <span
                className="flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                style={{ background: fill(hue[i]), color: "var(--color-moss)" }}
                aria-hidden
              >
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 py-1">
                <span className="block truncate text-body">{s.name}</span>
                <span className="block text-xs text-muted tabular-nums">{s.value}</span>
              </span>
              <span className="shrink-0 font-semibold text-bright tabular-nums">{s.percent}%</span>
            </span>
          );
          return (
            <li key={s.key} className="min-w-0">
              {s.items?.length ? (
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl hover:text-white [&::-webkit-details-marker]:hidden">
                    {row}
                    <svg
                      viewBox="0 0 16 16"
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m4 6 4 4 4-4" />
                    </svg>
                  </summary>
                  <ul className="mr-6 mb-2 ml-7 space-y-0.5 text-xs text-muted tabular-nums">
                    {s.items.map((it) => (
                      <li key={it.name} className="flex justify-between gap-3">
                        <span className="min-w-0 truncate">{it.name}</span>
                        <span className="shrink-0">{it.value}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <div className="flex min-h-11 items-center pr-6">{row}</div>
              )}
            </li>
          );
        })}
      </ol>
      <figcaption className="sr-only">{label}</figcaption>
    </figure>
  );
}
