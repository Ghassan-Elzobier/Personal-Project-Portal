import { useId } from "react";

/**
 * The portal's mark: two arms of blue light winding across a night disc into a gold
 * four-pointed star. src/app/icon.svg is the same drawing for the favicon: flat shapes only
 * at tab size, this detail from 48 px. Here it is inline, so it can move in the header and
 * on the sign-in page: the arms turn slowly inward, the star shines, the sparkles and the
 * specks of space twinkle (globals.css, "The portal mark"). It holds still when the system
 * asks for less motion. It is round, so give it a square box. The colours are its own
 * palette, named on .portal-mark in globals.css.
 */
export function PortalMark({ className = "size-8", label }: { className?: string; label?: string }) {
  const id = useId();
  return (
    <svg
      viewBox="0 0 64 64"
      className={`portal-mark shrink-0 ${className}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <clipPath id={`${id}-disc`}>
          <circle cx="32" cy="32" r="32" />
        </clipPath>
        <radialGradient id={`${id}-glint`}>
          <stop offset="0" style={{ stopColor: "white" }} />
          <stop offset="0.45" style={{ stopColor: "var(--portal-glint)", stopOpacity: 0.7 }} />
          <stop offset="1" style={{ stopColor: "var(--portal-glint)", stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="32" style={{ fill: "var(--portal-night)" }} />
      {/* Specks of space behind the swirl. */}
      <g>
        <circle
          className="portal-speck"
          cx="14"
          cy="22"
          r="0.5"
          style={{ fill: "var(--portal-speck)" }}
          fillOpacity={0.85}
        />
        <circle
          className="portal-speck"
          cx="50"
          cy="42"
          r="0.45"
          style={{ fill: "var(--portal-speck)" }}
          fillOpacity={0.75}
        />
        <circle
          className="portal-speck"
          cx="21"
          cy="50"
          r="0.4"
          style={{ fill: "var(--portal-speck)" }}
          fillOpacity={0.7}
        />
        <circle
          className="portal-speck"
          cx="44"
          cy="13"
          r="0.4"
          style={{ fill: "var(--portal-speck)" }}
          fillOpacity={0.65}
        />
        <circle
          className="portal-speck"
          cx="9"
          cy="38"
          r="0.35"
          style={{ fill: "var(--portal-speck)" }}
          fillOpacity={0.55}
        />
        <circle
          className="portal-speck"
          cx="55"
          cy="26"
          r="0.35"
          style={{ fill: "var(--portal-speck)" }}
          fillOpacity={0.55}
        />
      </g>
      {/* Two arms of light, each with a lit edge, wind into the star; they turn slowly inward. */}
      <g clipPath={`url(#${id}-disc)`}>
        <g className="portal-arms">
          <path
            d="M30.75 5.4L33.29 5.85L35.73 6.54L38.04 7.45L40.22 8.56L42.24 9.86L44.08 11.33L45.74 12.95L47.21 14.68L48.47 16.52L49.51 18.44L50.35 20.41L50.97 22.42L51.38 24.43L51.59 26.44L51.59 28.41L51.4 30.33L51.02 32.17L50.47 33.93L49.77 35.59L48.92 37.12L47.95 38.53L46.87 39.81L45.69 40.93L44.44 41.9L43.14 42.72L41.79 43.39L40.43 43.89L39.06 44.24L37.7 44.45L36.38 44.51L35.09 44.43L33.86 44.23L32.7 43.91L31.62 43.49L30.63 42.97L29.73 42.38L24.69 47.93L26.11 49.22L27.71 50.37L29.47 51.37L31.39 52.19L33.45 52.81L35.62 53.22L37.88 53.4L40.21 53.34L42.57 53.02L44.95 52.43L47.31 51.58L49.62 50.46L51.85 49.07L53.98 47.42L55.96 45.51L57.78 43.36L59.4 40.99L60.8 38.4L61.94 35.63L62.82 32.7L63.4 29.63L63.67 26.46L63.61 23.21L63.22 19.93L62.49 16.64L61.4 13.38L59.96 10.2L58.18 7.12L56.07 4.18L53.62 1.43L50.86 -1.11L47.82 -3.4L44.5 -5.4L40.95 -7.08L37.19 -8.42L33.25 -9.4Z"
            style={{ fill: "var(--portal-arm)" }}
          />
          <path
            d="M33.25 58.6L30.71 58.15L28.27 57.46L25.96 56.55L23.78 55.44L21.76 54.14L19.92 52.67L18.26 51.05L16.79 49.32L15.53 47.48L14.49 45.56L13.65 43.59L13.03 41.58L12.62 39.57L12.41 37.56L12.41 35.59L12.6 33.67L12.98 31.83L13.53 30.07L14.23 28.41L15.08 26.88L16.05 25.47L17.13 24.19L18.31 23.07L19.56 22.1L20.86 21.28L22.21 20.61L23.57 20.11L24.94 19.76L26.3 19.55L27.62 19.49L28.91 19.57L30.14 19.77L31.3 20.09L32.38 20.51L33.37 21.03L34.27 21.62L39.31 16.07L37.89 14.78L36.29 13.63L34.53 12.63L32.61 11.81L30.55 11.19L28.38 10.78L26.12 10.6L23.79 10.66L21.43 10.98L19.05 11.57L16.69 12.42L14.38 13.54L12.15 14.93L10.02 16.58L8.04 18.49L6.22 20.64L4.6 23.01L3.2 25.6L2.06 28.37L1.18 31.3L0.6 34.37L0.33 37.54L0.39 40.79L0.78 44.07L1.51 47.36L2.6 50.62L4.04 53.8L5.82 56.88L7.93 59.82L10.38 62.57L13.14 65.11L16.18 67.4L19.5 69.4L23.05 71.08L26.81 72.42L30.75 73.4Z"
            style={{ fill: "var(--portal-arm)" }}
          />
          <path
            d="M29.59 -0.02L32.08 0.27L34.5 0.76L36.85 1.43L39.12 2.27L41.28 3.28L43.33 4.44L45.26 5.75L47.05 7.18L48.71 8.74L50.21 10.4L51.56 12.15L52.75 13.98L53.77 15.87L54.63 17.81L55.32 19.78L55.84 21.78L56.19 23.78L56.38 25.78L56.41 27.75L56.28 29.69L56 31.59L55.58 33.43L55.01 35.2L54.32 36.89L53.5 38.49L52.57 40L51.54 41.4L50.42 42.7L49.22 43.87L47.95 44.93L46.61 45.86L45.24 46.67L43.82 47.34L42.38 47.89L40.93 48.31L39.48 48.6L39.57 49.2L41.08 48.94L42.59 48.55L44.1 48.02L45.59 47.36L47.05 46.56L48.46 45.63L49.82 44.56L51.11 43.36L52.32 42.04L53.43 40.59L54.45 39.04L55.34 37.37L56.11 35.61L56.75 33.76L57.24 31.84L57.58 29.85L57.77 27.8L57.78 25.72L57.63 23.6L57.3 21.48L56.79 19.35L56.1 17.24L55.23 15.17L54.19 13.14L52.96 11.17L51.57 9.29L50 7.49L48.28 5.8L46.39 4.24L44.37 2.81L42.2 1.53L39.92 0.41L37.52 -0.53L35.02 -1.29L32.43 -1.85L29.78 -2.21Z"
            style={{ fill: "var(--portal-arm-lit)" }}
            fillOpacity={0.9}
          />
          <path
            d="M34.41 64.02L31.92 63.73L29.5 63.24L27.15 62.57L24.88 61.73L22.72 60.72L20.67 59.56L18.74 58.25L16.95 56.82L15.29 55.26L13.79 53.6L12.44 51.85L11.25 50.02L10.23 48.13L9.37 46.19L8.68 44.22L8.16 42.22L7.81 40.22L7.62 38.22L7.59 36.25L7.72 34.31L8 32.41L8.42 30.57L8.99 28.8L9.68 27.11L10.5 25.51L11.43 24L12.46 22.6L13.58 21.3L14.78 20.13L16.05 19.07L17.39 18.14L18.76 17.33L20.18 16.66L21.62 16.11L23.07 15.69L24.52 15.4L24.43 14.8L22.92 15.06L21.41 15.45L19.9 15.98L18.41 16.64L16.95 17.44L15.54 18.37L14.18 19.44L12.89 20.64L11.68 21.96L10.57 23.41L9.55 24.96L8.66 26.63L7.89 28.39L7.25 30.24L6.76 32.16L6.42 34.15L6.23 36.2L6.22 38.28L6.37 40.4L6.7 42.52L7.21 44.65L7.9 46.76L8.77 48.83L9.81 50.86L11.04 52.83L12.43 54.71L14 56.51L15.72 58.2L17.61 59.76L19.63 61.19L21.8 62.47L24.08 63.59L26.48 64.53L28.98 65.29L31.57 65.85L34.22 66.21Z"
            style={{ fill: "var(--portal-arm-lit)" }}
            fillOpacity={0.9}
          />
        </g>
      </g>
      <g className="portal-star">
        <path
          d="M32 13.5Q34.8 29.2 43 32Q34.8 34.8 32 50.5Q29.2 34.8 21 32Q29.2 29.2 32 13.5Z"
          style={{ fill: "var(--portal-star-dark)" }}
        />
        <path d="M21 32Q29.2 29.2 32 13.5Q34.8 29.2 43 32Z" style={{ fill: "var(--portal-star-light)" }} />
        <circle cx="32" cy="32" r="2.4" fill={`url(#${id}-glint)`} />
      </g>
      <path
        className="portal-sparkle portal-sparkle-1"
        d="M45 17.4Q45.38 19.12 47.1 19.5Q45.38 19.88 45 21.6Q44.62 19.88 42.9 19.5Q44.62 19.12 45 17.4Z"
        style={{ fill: "var(--portal-sparkle)" }}
      />
      <path
        className="portal-sparkle portal-sparkle-2"
        d="M21.5 42.5Q21.77 43.73 23 44Q21.77 44.27 21.5 45.5Q21.23 44.27 20 44Q21.23 43.73 21.5 42.5Z"
        style={{ fill: "var(--portal-sparkle)" }}
      />
    </svg>
  );
}
