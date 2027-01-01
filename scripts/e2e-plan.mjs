#!/usr/bin/env node
// Prints the Playwright runs scripts/e2e.sh should make for its arguments, as
// counted, NUL-ended arguments. The decision is in src/lib/ci/e2e-plan.ts.
//
//   node --experimental-strip-types --no-warnings scripts/e2e-plan.mjs [playwright arguments]
import { e2ePlan, encodePlan } from "../src/lib/ci/e2e-plan.ts";

process.stdout.write(encodePlan(e2ePlan(process.argv.slice(2))));
