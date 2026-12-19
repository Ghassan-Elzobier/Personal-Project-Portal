#!/usr/bin/env bash
# Runs the end-to-end suite (e2e/) against a production build and the local
# Supabase stack. The same script runs on a laptop, in a Claude cloud session
# and in CI, so all three see the same thing.
#
#   npm run test:e2e                       everything
#   npm run test:e2e -- e2e/pages.spec.ts  one file (any Playwright arguments)
#   npm run test:e2e -- e2e/state-x.spec.ts   only save tests named: signs in, then
#                                          runs just those files (src/lib/ci/e2e-plan.ts)
#   npm run test:e2e:update                re-render screenshot baselines on purpose
#   npm run test:e2e:update -- e2e/visual.spec.ts   only that file's
#
# Playwright runs inside the official Playwright image, so screenshots render
# with the same fonts and browser everywhere. Without Docker it runs on the host
# and skips the screenshot suite, since host rendering differs.
# E2E_SKIP_BUILD=1 reuses the last build.
# A run after an earlier one on this machine first resets the local database to
# migrations and seed.sql, so leftovers of a failed save test can't fail it;
# E2E_KEEP_DB=1 keeps the database as it is.
set -euo pipefail
cd "$(dirname "$0")/.."

PLAYWRIGHT_IMAGE="mcr.microsoft.com/playwright:v$(node -p 'require("@playwright/test/package.json").version')-noble"

# 1 and 2. The local database and the test environment (shared with `npm run debug`).
source scripts/e2e-env.sh

# 2b. An earlier run used this database (its save tests may have left data
#     behind), so start again from the seed. A fresh checkout, as in CI, has no
#     marker and pays nothing.
DB_USED_MARKER="e2e/.auth/db-used"
if [ -f "$DB_USED_MARKER" ]; then
  if [ "${E2E_KEEP_DB:-}" = "1" ]; then
    echo "E2E_KEEP_DB=1: keeping the local database as an earlier run left it." >&2
  else
    echo "An earlier run used the local database: resetting it to the seed (E2E_KEEP_DB=1 skips this)." >&2
    npx supabase db reset
    rm -f "$DB_USED_MARKER"
  fi
fi

# 3. A production build pointed at the local stack, made as Vercel makes it (npm run build).
if [ "${E2E_SKIP_BUILD:-}" != "1" ]; then
  npm run build
fi

mkdir -p e2e/.auth
# From here on the suite may change the database; the next run resets it.
touch "$DB_USED_MARKER"

# 4. The suite. Naming only save tests (e2e/state-*.spec.ts) makes two runs, sign-in
#    and then just those files, instead of every suite the state project depends on.
#    Anything else, as in CI, is one run of the arguments as given.
plan=()
mapfile -d '' plan < <(node --experimental-strip-types --no-warnings scripts/e2e-plan.mjs "$@")
wait $!
if [ "${#plan[@]}" -eq 0 ]; then
  echo "scripts/e2e-plan.mjs gave no runs." >&2
  exit 1
fi

if command -v docker >/dev/null 2>&1 && [ "${E2E_NO_DOCKER:-}" != "1" ]; then
  env_args=()
  for name in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY NEXT_PUBLIC_SITE_URL \
    PORTAL_TIMEZONE PORTAL_FIXED_NOW NEXT_TELEMETRY_DISABLED CI; do
    env_args+=(-e "$name")
  done
  while IFS= read -r name; do env_args+=(-e "$name"); done < <(sed -nE 's/^([A-Z_][A-Z0-9_]*)=.*/\1/p' .env.example)
  playwright() {
    docker run --rm --network host --ipc host \
      --user "$(id -u):$(id -g)" -e HOME=/tmp "${env_args[@]}" \
      -v "$PWD":/work -w /work "$PLAYWRIGHT_IMAGE" \
      npx playwright test "$@"
  }
else
  echo "Docker not found: running on the host and skipping screenshots." >&2
  playwright() { npx playwright test --grep-invert "looks as approved" "$@"; }
fi

i=0
while [ "$i" -lt "${#plan[@]}" ]; do
  count="${plan[$i]}"
  run_args=("${plan[@]:$((i + 1)):count}")
  i=$((i + 1 + count))
  playwright "${run_args[@]}"
done
