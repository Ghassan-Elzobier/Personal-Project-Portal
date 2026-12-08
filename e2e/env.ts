// Shared settings for the end-to-end suite. scripts/e2e.sh exports the
// Supabase values from `supabase status` before Playwright starts.

export const PORT = 3100;
export const BASE_URL = `http://localhost:${PORT}`;

/** The made-up Lunch Flow (e2e/fake-lunchflow.mjs); scripts/e2e-env.sh points the app at it. */
export const FAKE_LUNCHFLOW = "http://localhost:3199";

/** The made-up Claude API (e2e/fake-claude.mjs); scripts/e2e-env.sh points the app at it. */
export const FAKE_CLAUDE = "http://localhost:3198";

/** The made-up work Asana (e2e/fake-asana-work.mjs); scripts/e2e-env.sh points the app at it. */
export const FAKE_ASANA_WORK = "http://localhost:3197";

/** The made-up owner from supabase/seed.sql. */
export const OWNER_EMAIL = "owner@example.test";

/** Where the signed-in browser state is kept between the setup and the tests. */
export const OWNER_STATE = "e2e/.auth/owner.json";

/** The instant every server render and browser clock is pinned to (a Monday morning). */
export const FIXED_NOW = process.env.PORTAL_FIXED_NOW ?? "2026-11-16T09:30:00Z";

/** Every page the owner can open, with the heading it must show. */
export const OWNER_PAGES: { path: string; heading: RegExp }[] = [
  { path: "/", heading: /./ },
  { path: "/schedule", heading: /Schedule/i },
  { path: "/compass", heading: /Compass/i },
  { path: "/compass/memory", heading: /What Compass remembers/i },
  { path: "/study", heading: /Study/i },
  { path: "/study/learn", heading: /Learn/i },
  { path: "/study/graph", heading: /Knowledge graph/i },
  { path: "/lab", heading: /renderer/i },
  { path: "/library", heading: /Book|Library/i },
  { path: "/jobs", heading: /Jobs/i },
  { path: "/tasks", heading: /Tasks/i },
  { path: "/timeline", heading: /Timeline/i },
  { path: "/log", heading: /Log/i },
  { path: "/week", heading: /update|week/i },
  { path: "/roadmap", heading: /Roadmap/i },
  { path: "/job-hunt", heading: /Job hunt/i },
  { path: "/progress", heading: /Progress/i },
  { path: "/people", heading: /People/i },
  { path: "/clients", heading: /Clients/i },
  { path: "/work-asana", heading: /Work Asana/i },
  { path: "/claude", heading: /Claude/i },
  { path: "/design", heading: /Design/i },
  { path: "/errors", heading: /Errors/i },
  { path: "/errors/5eed0000000000000000000000000001", heading: /TypeError/ },
  { path: "/life", heading: /./ },
  { path: "/life/gym", heading: /Gym/i },
  { path: "/life/kitchen", heading: /Kitchen/i },
  { path: "/life/cook", heading: /Cook/i },
  { path: "/life/body", heading: /Body/i },
  { path: "/life/recipes", heading: /Recipes/i },
  { path: "/life/settings", heading: /Settings|Life/i },
  { path: "/life/money", heading: /Money/i },
  { path: "/life/todos", heading: /To-dos/i },
];
