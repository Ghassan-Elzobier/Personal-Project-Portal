import "server-only";
import { headers } from "next/headers";
import { after } from "next/server";
import { connectorCaller } from "../supabase/caller";
import { reportQuietly, worthReporting, type ErrorClass } from "./caught";
import { reportServerError } from "./store";

/**
 * Reports an error a catch-all turned into a message for the owner, unless it is
 * one of the `expected` classes (see worthReporting). The report is sent after the
 * reply has gone back, through the same scrubber and grouping as a crash. Never
 * throws. `where.route` names the space ("/life") and `where.context` the
 * operation ("life change"), so each catch-all groups on its own.
 */
export async function reportCaught(
  error: unknown,
  where: { route: string; context: string },
  expected: readonly ErrorClass[] = [],
): Promise<void> {
  if (!worthReporting(error, expected)) return;
  try {
    // A connector call proves itself with its token, which travels with the call.
    // A page cannot read the request inside after(), so its session is read now.
    const connector = connectorCaller() !== undefined;
    const request = connector ? undefined : await headers();
    const from = request
      ? { cookieHeader: request.get("cookie") ?? "", userAgent: request.get("user-agent") ?? undefined }
      : {};
    reportQuietly(
      () => reportServerError(error, { source: connector ? "connector" : "server", ...where }, from),
      after,
    );
  } catch (err) {
    console.error("Could not report a caught error", err);
  }
}
