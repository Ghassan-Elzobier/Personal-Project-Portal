import { useId } from "react";

/**
 * The portal's mark: a standing, rippling gateway with a gold star at its heart.
 * src/app/icon.svg draws it for the favicon and app icons; here it is inline, so
 * it can move in the header and on the sign-in page: each ripple turns at its own
 * pace and the star and sparkles shine (globals.css, "The portal mark"). It holds
 * still when the system asks for less motion. It is three wide to four tall. The
 * colours are its own palette, named on .portal-mark in globals.css.
 */
export function PortalMark({ className = "h-8 w-6", label }: { className?: string; label?: string }) {
  const id = useId();
  return (
    <svg
      viewBox="8 0 48 64"
      className={`portal-mark shrink-0 ${className}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <radialGradient id={`${id}-halo`} cx="32" cy="32" r="31" gradientUnits="userSpaceOnUse">
          <stop offset=".72" style={{ stopColor: "var(--portal-halo)", stopOpacity: 0.55 }} />
          <stop offset="1" style={{ stopColor: "var(--portal-halo)", stopOpacity: 0 }} />
        </radialGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" style={{ stopColor: "var(--portal-star-glow)", stopOpacity: 0.6 }} />
          <stop offset=".5" style={{ stopColor: "var(--portal-star-haze)", stopOpacity: 0.18 }} />
          <stop offset="1" style={{ stopColor: "var(--portal-star-haze)", stopOpacity: 0 }} />
        </radialGradient>
        <radialGradient id={`${id}-glint`}>
          <stop offset="0" style={{ stopColor: "white", stopOpacity: 0.95 }} />
          <stop offset="1" style={{ stopColor: "white", stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      {/* The ripples turn in a circle; this squeezes them into a standing oval. */}
      <g transform="matrix(.72 0 0 1 8.96 0)">
        <circle cx="32" cy="32" r="31" fill={`url(#${id}-halo)`} />
        <g className="portal-band portal-band-0">
          <path
            d="M59.5 32C59.9 34 60.2 36.3 59.9 38.4C59.5 40.4 58.5 42.5 57.4 44.2C56.2 46 54.5 47.3 53 48.8C51.6 50.2 50.1 51.5 48.6 52.9C47.1 54.2 45.7 55.8 44 56.9C42.3 58 40.3 59 38.3 59.5C36.3 59.9 34 59.7 32 59.5C30 59.3 28 58.6 26 58.2C24 57.7 22.1 57.3 20.1 56.7C18.2 56 16 55.3 14.3 54.1C12.7 53 11.1 51.3 10 49.5C9 47.8 8.4 45.6 7.8 43.6C7.2 41.7 6.8 39.8 6.3 37.9C5.7 35.9 4.9 34 4.5 32C4.1 30 3.8 27.7 4.1 25.6C4.5 23.6 5.5 21.5 6.6 19.8C7.8 18 9.5 16.7 11 15.2C12.4 13.8 13.9 12.5 15.4 11.1C16.9 9.8 18.3 8.2 20 7.1C21.7 6 23.7 5 25.7 4.5C27.7 4.1 30 4.3 32 4.5C34 4.7 36 5.4 38 5.8C40 6.3 41.9 6.7 43.9 7.3C45.8 8 48 8.7 49.7 9.9C51.3 11 52.9 12.7 54 14.5C55 16.2 55.6 18.4 56.2 20.4C56.8 22.3 57.2 24.2 57.7 26.1C58.3 28.1 59.1 30 59.5 32Z"
            style={{ fill: "var(--portal-ripple-0)" }}
          />
        </g>
        <g className="portal-band portal-band-1">
          <path
            id={`${id}-b1`}
            d="M56.4 32C56.5 33.8 56.2 35.7 55.7 37.4C55.2 39.1 54.1 40.7 53.2 42.2C52.2 43.7 51.3 45.1 50.3 46.6C49.3 48 48.4 49.7 47.1 51C45.9 52.3 44.4 53.6 42.7 54.3C41.1 55 39.1 55.2 37.3 55.3C35.5 55.4 33.7 55 32 54.9C30.3 54.8 28.6 54.8 26.8 54.6C25.1 54.5 23.1 54.6 21.4 54.1C19.6 53.5 17.8 52.7 16.5 51.5C15.1 50.3 14.2 48.5 13.3 46.9C12.4 45.3 11.9 43.6 11.2 42C10.5 40.4 9.7 38.9 9.1 37.2C8.5 35.6 7.7 33.8 7.6 32C7.5 30.2 7.8 28.3 8.3 26.6C8.8 24.9 9.9 23.3 10.8 21.8C11.8 20.3 12.7 18.9 13.7 17.4C14.7 16 15.6 14.3 16.9 13C18.1 11.7 19.6 10.4 21.3 9.7C22.9 9 24.9 8.8 26.7 8.7C28.5 8.6 30.3 9 32 9.1C33.7 9.2 35.4 9.2 37.2 9.4C38.9 9.5 40.9 9.4 42.6 9.9C44.4 10.5 46.2 11.3 47.5 12.5C48.9 13.7 49.8 15.5 50.7 17.1C51.6 18.7 52.1 20.4 52.8 22C53.5 23.6 54.3 25.1 54.9 26.8C55.5 28.4 56.3 30.2 56.4 32Z"
            style={{ fill: "var(--portal-ripple-1)" }}
          />
          <use
            href={`#${id}-b1`}
            fill="none"
            style={{ stroke: "var(--portal-ripple-edge)" }}
            strokeWidth={0.8}
            strokeOpacity={0.5}
          />
        </g>
        <g className="portal-band portal-band-2">
          <path
            id={`${id}-b2`}
            d="M52.9 32C52.7 33.5 51.9 35 51.3 36.4C50.7 37.8 50 39 49.4 40.4C48.8 41.7 48.5 43.2 47.8 44.6C47.1 46 46.4 47.6 45.2 48.6C44.1 49.6 42.5 50.4 41.1 50.8C39.6 51.3 37.9 51.2 36.4 51.3C34.9 51.5 33.5 51.5 32 51.6C30.5 51.7 29 52 27.5 51.9C26 51.7 24.3 51.5 22.9 50.8C21.6 50.1 20.4 49 19.3 47.9C18.3 46.8 17.5 45.5 16.6 44.3C15.7 43.1 14.7 42 13.8 40.7C13 39.5 11.9 38.1 11.5 36.7C11 35.2 10.9 33.5 11.1 32C11.3 30.5 12.1 29 12.7 27.6C13.3 26.2 14 25 14.6 23.6C15.2 22.3 15.5 20.8 16.2 19.4C16.9 18 17.6 16.4 18.8 15.4C19.9 14.4 21.5 13.6 22.9 13.2C24.4 12.7 26.1 12.8 27.6 12.7C29.1 12.5 30.5 12.5 32 12.4C33.5 12.3 35 12 36.5 12.1C38 12.3 39.7 12.5 41.1 13.2C42.4 13.9 43.6 15 44.7 16.1C45.7 17.2 46.5 18.5 47.4 19.7C48.3 20.9 49.3 22 50.2 23.3C51 24.5 52.1 25.9 52.5 27.3C53 28.8 53.1 30.5 52.9 32Z"
            style={{ fill: "var(--portal-ripple-2)" }}
          />
          <use
            href={`#${id}-b2`}
            fill="none"
            style={{ stroke: "var(--portal-ripple-edge)" }}
            strokeWidth={0.7}
            strokeOpacity={0.4}
          />
        </g>
        <g className="portal-band portal-band-3">
          <path
            id={`${id}-b3`}
            d="M48.8 32C48.5 33.2 48 34.4 47.6 35.6C47.3 36.7 47.1 37.9 46.7 39.1C46.4 40.3 46.1 41.6 45.4 42.7C44.7 43.7 43.7 44.7 42.6 45.3C41.6 46 40.3 46.3 39.1 46.7C37.9 47.1 36.8 47.4 35.6 47.8C34.4 48.2 33.2 48.8 32 49C30.8 49.2 29.3 49.4 28.1 49.1C26.9 48.7 25.7 47.9 24.7 47.1C23.7 46.3 23 45.2 22.1 44.4C21.2 43.5 20.4 42.8 19.4 42C18.5 41.2 17.3 40.5 16.5 39.4C15.8 38.4 15.1 37.2 14.9 35.9C14.6 34.7 15 33.2 15.2 32C15.5 30.8 16 29.6 16.4 28.4C16.7 27.3 16.9 26.1 17.3 24.9C17.6 23.7 17.9 22.4 18.6 21.3C19.3 20.3 20.3 19.3 21.4 18.7C22.4 18 23.7 17.7 24.9 17.3C26.1 16.9 27.2 16.6 28.4 16.2C29.6 15.8 30.8 15.2 32 15C33.2 14.8 34.7 14.6 35.9 14.9C37.1 15.3 38.3 16.1 39.3 16.9C40.3 17.7 41 18.8 41.9 19.6C42.8 20.5 43.6 21.2 44.6 22C45.5 22.8 46.7 23.5 47.5 24.6C48.2 25.6 48.9 26.8 49.1 28.1C49.4 29.3 49 30.8 48.8 32Z"
            style={{ fill: "var(--portal-ripple-3)" }}
          />
          <use
            href={`#${id}-b3`}
            fill="none"
            style={{ stroke: "var(--portal-ripple-edge)" }}
            strokeWidth={0.6}
            strokeOpacity={0.3}
          />
        </g>
        <g className="portal-band portal-band-4">
          <path
            id={`${id}-b4`}
            d="M44.6 32C44.5 33 44.7 33.9 44.6 34.9C44.6 35.9 44.7 37 44.4 38C44.1 38.9 43.4 39.8 42.7 40.5C41.9 41.2 40.8 41.5 39.9 41.9C39 42.3 38.1 42.6 37.3 43C36.5 43.5 35.8 44.2 34.9 44.6C34 45.1 33 45.7 32 45.9C31 46 29.9 45.7 29 45.3C28 44.9 27.3 44.1 26.5 43.5C25.7 42.9 25 42.3 24.2 41.8C23.4 41.2 22.4 40.9 21.7 40.2C21 39.6 20.2 38.8 19.8 37.9C19.3 37 19.3 35.9 19.2 34.9C19.2 33.9 19.4 33 19.4 32C19.5 31 19.3 30.1 19.4 29.1C19.4 28.1 19.3 27 19.6 26C19.9 25.1 20.6 24.2 21.3 23.5C22.1 22.8 23.2 22.5 24.1 22.1C25 21.7 25.9 21.4 26.7 21C27.5 20.5 28.2 19.8 29.1 19.4C30 18.9 31 18.3 32 18.1C33 18 34.1 18.3 35 18.7C36 19.1 36.7 19.9 37.5 20.5C38.3 21.1 39 21.7 39.8 22.2C40.6 22.8 41.6 23.1 42.3 23.8C43 24.4 43.8 25.2 44.2 26.1C44.7 27 44.7 28.1 44.8 29.1C44.8 30.1 44.6 31 44.6 32Z"
            style={{ fill: "var(--portal-ripple-4)" }}
          />
          <use
            href={`#${id}-b4`}
            fill="none"
            style={{ stroke: "var(--portal-ripple-edge)" }}
            strokeWidth={0.5}
            strokeOpacity={0.3}
          />
        </g>
        <g className="portal-band portal-band-5">
          <path
            d="M40.9 32C41.1 32.7 41.5 33.4 41.6 34.2C41.6 34.9 41.6 35.8 41.2 36.4C40.9 37.1 40.1 37.6 39.5 38C38.9 38.4 38.2 38.6 37.6 39C37 39.4 36.6 39.9 36 40.3C35.4 40.7 34.9 41.4 34.2 41.6C33.5 41.9 32.7 41.9 32 41.8C31.3 41.7 30.6 41.2 30 40.9C29.3 40.7 28.7 40.4 28.1 40.2C27.4 39.9 26.6 39.9 25.9 39.6C25.2 39.3 24.5 38.9 24 38.4C23.6 37.8 23.4 36.9 23.3 36.2C23.2 35.4 23.5 34.6 23.4 34C23.4 33.3 23.3 32.7 23.1 32C22.9 31.3 22.5 30.6 22.4 29.8C22.4 29.1 22.4 28.2 22.8 27.6C23.1 26.9 23.9 26.4 24.5 26C25.1 25.6 25.8 25.4 26.4 25C27 24.6 27.4 24.1 28 23.7C28.6 23.3 29.1 22.6 29.8 22.4C30.5 22.1 31.3 22.1 32 22.2C32.7 22.3 33.4 22.8 34 23.1C34.7 23.3 35.3 23.6 35.9 23.8C36.6 24.1 37.4 24.1 38.1 24.4C38.8 24.7 39.5 25.1 40 25.6C40.4 26.2 40.6 27.1 40.7 27.8C40.8 28.6 40.5 29.4 40.6 30C40.6 30.7 40.7 31.3 40.9 32Z"
            style={{ fill: "var(--portal-ripple-5)" }}
          />
        </g>
      </g>
      <g className="portal-star">
        <circle cx="32" cy="32.5" r="21.9" fill={`url(#${id}-glow)`} />
        <path d="M32 32.5L32 15Q32.8 22.9 35.2 27.3Z" style={{ fill: "var(--portal-star-light)" }} />
        <path d="M32 32.5L35.2 27.3Q37.5 31.7 41.5 32.5Z" style={{ fill: "var(--portal-star-light)" }} />
        <path d="M32 32.5L41.5 32.5Q37.5 33.3 35.2 37.7Z" style={{ fill: "var(--portal-star-dark)" }} />
        <path d="M32 32.5L35.2 37.7Q32.8 42 32 50Z" style={{ fill: "var(--portal-star-dark)" }} />
        <path d="M32 32.5L32 50Q31.2 42 28.8 37.7Z" style={{ fill: "var(--portal-star-dark)" }} />
        <path d="M32 32.5L28.8 37.7Q26.4 33.3 22.5 32.5Z" style={{ fill: "var(--portal-star-dark)" }} />
        <path d="M32 32.5L22.5 32.5Q26.4 31.7 28.8 27.3Z" style={{ fill: "var(--portal-star-light)" }} />
        <path d="M32 32.5L28.8 27.3Q31.2 22.9 32 15Z" style={{ fill: "var(--portal-star-light)" }} />
        <circle cx="32" cy="32.5" r="2.7" fill={`url(#${id}-glint)`} />
      </g>
      <path
        className="portal-sparkle portal-sparkle-1"
        d="M42 13.7Q42.6 15.9 44.8 16.5Q42.6 17.1 42 19.3Q41.4 17.1 39.2 16.5Q41.4 15.9 42 13.7Z"
        style={{ fill: "var(--portal-sparkle)" }}
      />
      <path
        className="portal-sparkle portal-sparkle-2"
        d="M22.5 44.1Q22.9 45.6 24.4 46Q22.9 46.4 22.5 47.9Q22.1 46.4 20.6 46Q22.1 45.6 22.5 44.1Z"
        style={{ fill: "var(--portal-sparkle)" }}
      />
    </svg>
  );
}
