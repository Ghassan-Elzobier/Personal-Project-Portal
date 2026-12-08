import { useId } from "react";

/**
 * The portal's mark: a lit disc with the portal's mouth set low and to the right, so you look
 * into it, and a gold four-pointed star waiting inside. src/app/icon.svg is the same drawing
 * for the favicon: flat shapes only at tab size, this detail from 48 px. Here it is inline, so
 * it can move in the header and on the sign-in page: the ripples in the mouth turn, the star
 * shines, the sparkles and the specks of space twinkle (globals.css, "The portal mark"). It
 * holds still when the system asks for less motion. It is round, so give it a square box.
 * The colours are its own palette, named on .portal-mark in globals.css.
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
        <clipPath id={`${id}-mouth`}>
          <circle cx="34" cy="34" r="22" />
        </clipPath>
        <radialGradient id={`${id}-glint`}>
          <stop offset="0" style={{ stopColor: "white" }} />
          <stop offset="0.45" style={{ stopColor: "var(--portal-glint)", stopOpacity: 0.7 }} />
          <stop offset="1" style={{ stopColor: "var(--portal-glint)", stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="32" style={{ fill: "var(--portal-rim)" }} />
      <path
        d="M0 32A32 32 0 0 1 32 0A32 32 0 0 1 54.63 9.37L9.37 54.63A32 32 0 0 1 0 32Z"
        style={{ fill: "var(--portal-rim-lit)" }}
      />
      <circle cx="34" cy="34" r="22" style={{ fill: "var(--portal-mouth)" }} />
      {/* Ripples and specks of space in the mouth; each ripple turns at its own pace. */}
      <g clipPath={`url(#${id}-mouth)`}>
        <g transform="translate(34.4 34.4)">
          <path
            className="portal-ripple portal-ripple-0"
            d="M19.2 0C19.27 1 19.29 2.03 19.19 3.04C19.08 4.04 18.88 5.07 18.56 6.03C18.25 7 17.81 7.94 17.31 8.82C16.8 9.69 16.18 10.52 15.53 11.29C14.88 12.05 14.16 12.75 13.42 13.42C12.68 14.08 11.9 14.69 11.1 15.27C10.3 15.86 9.47 16.41 8.61 16.91C7.75 17.4 6.86 17.88 5.93 18.26C5 18.64 4.03 18.98 3.04 19.19C2.05 19.4 1.01 19.52 0 19.52C-1.01 19.52 -2.05 19.4 -3.04 19.19C-4.03 18.98 -5 18.64 -5.93 18.26C-6.86 17.88 -7.75 17.4 -8.61 16.91C-9.47 16.41 -10.3 15.86 -11.1 15.27C-11.9 14.69 -12.68 14.08 -13.42 13.42C-14.16 12.75 -14.88 12.05 -15.53 11.29C-16.18 10.52 -16.8 9.69 -17.31 8.82C-17.81 7.94 -18.25 7 -18.56 6.03C-18.88 5.07 -19.08 4.04 -19.19 3.04C-19.29 2.03 -19.27 1 -19.2 0C-19.13 -1 -18.95 -2 -18.74 -2.97C-18.53 -3.94 -18.26 -4.89 -17.96 -5.83C-17.65 -6.78 -17.31 -7.71 -16.91 -8.61C-16.5 -9.52 -16.06 -10.43 -15.53 -11.29C-15 -12.14 -14.41 -12.99 -13.74 -13.74C-13.06 -14.49 -12.29 -15.2 -11.47 -15.79C-10.65 -16.39 -9.74 -16.9 -8.82 -17.31C-7.9 -17.72 -6.91 -18.02 -5.93 -18.26C-4.96 -18.5 -3.96 -18.64 -2.97 -18.74C-1.98 -18.84 -0.99 -18.88 0 -18.88C0.99 -18.88 1.98 -18.84 2.97 -18.74C3.96 -18.64 4.96 -18.5 5.93 -18.26C6.91 -18.02 7.9 -17.72 8.82 -17.31C9.74 -16.9 10.65 -16.39 11.47 -15.79C12.29 -15.2 13.06 -14.49 13.74 -13.74C14.41 -12.99 15 -12.14 15.53 -11.29C16.06 -10.43 16.5 -9.52 16.91 -8.61C17.31 -7.71 17.65 -6.78 17.96 -5.83C18.26 -4.89 18.53 -3.94 18.74 -2.97C18.95 -2 19.13 -1 19.2 0Z"
            fill="none"
            style={{ stroke: "var(--portal-shimmer)" }}
            strokeOpacity={0.34}
            strokeWidth={0.6}
          />
        </g>
        <g transform="translate(34.8 34.8)">
          <path
            className="portal-ripple portal-ripple-1"
            d="M15.92 0C15.91 0.83 15.79 1.67 15.6 2.47C15.41 3.27 15.12 4.06 14.8 4.81C14.48 5.56 14.08 6.27 13.67 6.97C13.27 7.66 12.83 8.33 12.36 8.98C11.9 9.64 11.42 10.28 10.89 10.89C10.36 11.5 9.81 12.12 9.19 12.65C8.58 13.19 7.91 13.71 7.2 14.13C6.48 14.54 5.71 14.89 4.92 15.14C4.13 15.38 3.29 15.53 2.47 15.6C1.65 15.67 0.81 15.63 0 15.56C-0.81 15.48 -1.61 15.33 -2.4 15.16C-3.19 14.99 -3.96 14.77 -4.72 14.53C-5.49 14.3 -6.25 14.04 -6.99 13.73C-7.74 13.41 -8.49 13.07 -9.19 12.65C-9.9 12.23 -10.6 11.76 -11.21 11.21C-11.82 10.66 -12.4 10.03 -12.88 9.36C-13.35 8.68 -13.75 7.93 -14.07 7.17C-14.39 6.41 -14.62 5.6 -14.8 4.81C-14.98 4.01 -15.08 3.2 -15.16 2.4C-15.24 1.6 -15.27 0.8 -15.28 0C-15.29 -0.8 -15.28 -1.6 -15.22 -2.41C-15.15 -3.22 -15.06 -4.04 -14.88 -4.83C-14.69 -5.63 -14.46 -6.44 -14.13 -7.2C-13.79 -7.95 -13.37 -8.69 -12.88 -9.36C-12.38 -10.02 -11.79 -10.63 -11.17 -11.17C-10.55 -11.71 -9.85 -12.17 -9.15 -12.59C-8.44 -13 -7.7 -13.35 -6.97 -13.67C-6.23 -14 -5.48 -14.28 -4.72 -14.53C-3.96 -14.79 -3.2 -15.03 -2.41 -15.22C-1.62 -15.4 -0.81 -15.57 0 -15.64C0.81 -15.72 1.66 -15.74 2.48 -15.66C3.3 -15.57 4.14 -15.4 4.92 -15.14C5.7 -14.87 6.47 -14.5 7.17 -14.07C7.88 -13.65 8.53 -13.12 9.15 -12.59C9.76 -12.05 10.32 -11.45 10.85 -10.85C11.39 -10.25 11.88 -9.63 12.36 -8.98C12.84 -8.34 13.31 -7.69 13.73 -6.99C14.14 -6.3 14.55 -5.59 14.88 -4.83C15.2 -4.08 15.48 -3.29 15.66 -2.48C15.83 -1.67 15.93 -0.83 15.92 0Z"
            fill="none"
            style={{ stroke: "var(--portal-shimmer)" }}
            strokeOpacity={0.27}
            strokeWidth={0.6}
          />
        </g>
        <g transform="translate(35.2 35.2)">
          <path
            className="portal-ripple portal-ripple-2"
            d="M12.12 0C12.05 0.63 11.91 1.25 11.78 1.87C11.64 2.48 11.48 3.07 11.31 3.67C11.13 4.27 10.96 4.87 10.73 5.47C10.5 6.06 10.25 6.66 9.94 7.22C9.62 7.78 9.25 8.34 8.82 8.82C8.39 9.31 7.89 9.76 7.35 10.12C6.82 10.49 6.21 10.78 5.61 11.01C5.01 11.25 4.37 11.4 3.74 11.53C3.12 11.65 2.49 11.72 1.87 11.78C1.24 11.84 0.62 11.87 0 11.89C-0.62 11.91 -1.25 11.93 -1.88 11.89C-2.52 11.86 -3.17 11.81 -3.8 11.68C-4.43 11.55 -5.07 11.38 -5.66 11.12C-6.26 10.86 -6.84 10.52 -7.35 10.12C-7.87 9.72 -8.33 9.24 -8.74 8.74C-9.15 8.24 -9.49 7.68 -9.8 7.12C-10.12 6.57 -10.37 5.99 -10.62 5.41C-10.87 4.84 -11.1 4.26 -11.31 3.67C-11.52 3.09 -11.73 2.5 -11.89 1.88C-12.05 1.27 -12.21 0.64 -12.28 0C-12.35 -0.64 -12.39 -1.31 -12.32 -1.95C-12.26 -2.6 -12.12 -3.26 -11.9 -3.87C-11.68 -4.48 -11.36 -5.07 -11.01 -5.61C-10.66 -6.15 -10.23 -6.65 -9.8 -7.12C-9.37 -7.59 -8.9 -8.01 -8.43 -8.43C-7.96 -8.85 -7.48 -9.24 -6.99 -9.62C-6.49 -10 -6 -10.38 -5.47 -10.73C-4.93 -11.07 -4.38 -11.41 -3.8 -11.68C-3.21 -11.95 -2.58 -12.18 -1.95 -12.32C-1.32 -12.46 -0.65 -12.53 0 -12.51C0.65 -12.49 1.31 -12.37 1.93 -12.21C2.56 -12.04 3.16 -11.79 3.74 -11.53C4.32 -11.26 4.87 -10.94 5.41 -10.62C5.95 -10.31 6.47 -9.97 6.99 -9.62C7.51 -9.27 8.02 -8.91 8.51 -8.51C9 -8.11 9.5 -7.69 9.94 -7.22C10.37 -6.74 10.79 -6.22 11.12 -5.66C11.44 -5.11 11.72 -4.49 11.9 -3.87C12.08 -3.24 12.17 -2.58 12.21 -1.93C12.25 -1.29 12.19 -0.63 12.12 0Z"
            fill="none"
            style={{ stroke: "var(--portal-shimmer)" }}
            strokeOpacity={0.2}
            strokeWidth={0.6}
          />
        </g>
        <circle
          className="portal-speck"
          cx="22"
          cy="27"
          r="0.55"
          style={{ fill: "var(--portal-shimmer)" }}
          fillOpacity={0.9}
        />
        <circle
          className="portal-speck"
          cx="47"
          cy="41"
          r="0.45"
          style={{ fill: "var(--portal-shimmer)" }}
          fillOpacity={0.75}
        />
        <circle
          className="portal-speck"
          cx="25"
          cy="47"
          r="0.5"
          style={{ fill: "var(--portal-shimmer)" }}
          fillOpacity={0.8}
        />
        <circle
          className="portal-speck"
          cx="43"
          cy="50.5"
          r="0.35"
          style={{ fill: "var(--portal-shimmer)" }}
          fillOpacity={0.6}
        />
        <circle
          className="portal-speck"
          cx="29.5"
          cy="18.5"
          r="0.35"
          style={{ fill: "var(--portal-shimmer)" }}
          fillOpacity={0.6}
        />
        <circle
          className="portal-speck"
          cx="50"
          cy="31"
          r="0.4"
          style={{ fill: "var(--portal-shimmer)" }}
          fillOpacity={0.7}
        />
      </g>
      {/* The light catches the lip of the mouth and the rim of the disc. */}
      <path
        d="M14.47 45.27A22.55 22.55 0 0 1 45.28 14.47"
        fill="none"
        style={{ stroke: "var(--portal-shimmer)" }}
        strokeOpacity={0.6}
        strokeWidth={0.9}
        strokeLinecap="round"
      />
      <path
        d="M2.15 40A30.9 30.9 0 0 1 40 2.15"
        fill="none"
        style={{ stroke: "white" }}
        strokeOpacity={0.35}
        strokeWidth={0.8}
        strokeLinecap="round"
      />
      <g className="portal-star">
        <path
          d="M34 16.5Q36.9 31.1 45 34Q36.9 36.9 34 51.5Q31.1 36.9 23 34Q31.1 31.1 34 16.5Z"
          style={{ fill: "var(--portal-star-dark)" }}
        />
        <path d="M23 34Q31.1 31.1 34 16.5Q36.9 31.1 45 34Z" style={{ fill: "var(--portal-star-light)" }} />
        <circle cx="34" cy="34" r="2.6" fill={`url(#${id}-glint)`} />
      </g>
      <path
        className="portal-sparkle portal-sparkle-1"
        d="M46.5 20.6Q46.93 22.57 48.9 23Q46.93 23.43 46.5 25.4Q46.07 23.43 44.1 23Q46.07 22.57 46.5 20.6Z"
        style={{ fill: "var(--portal-sparkle)" }}
      />
      <path
        className="portal-sparkle portal-sparkle-2"
        d="M24 43.9Q24.29 45.21 25.6 45.5Q24.29 45.79 24 47.1Q23.71 45.79 22.4 45.5Q23.71 45.21 24 43.9Z"
        style={{ fill: "var(--portal-sparkle)" }}
      />
    </svg>
  );
}
