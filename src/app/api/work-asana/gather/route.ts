import { NextResponse } from "next/server";
import { cronSecret } from "@/lib/config/env";
import { cronAllowed } from "@/lib/money/keys";
import { gatherNow } from "@/lib/work/operations";

// Where Vercel Cron gathers the owner's open work Asana tasks into their private
// project, and their projects into their portfolio, a few times a day (vercel.json), so new work assigned to them lands
// there even on days they don't open the portal. It has no browser session, so
// Vercel's CRON_SECRET is its proof; it touches only Asana, never the database.
// The answer says only how the run went, never a name.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!cronAllowed(request.headers.get("authorization"), cronSecret())) {
    return new NextResponse(null, { status: 401 });
  }
  const result = await gatherNow();
  if (result.error !== undefined) return NextResponse.json({ ran: false }, { status: 502 });
  return NextResponse.json(
    result.value
      ? {
          ran: true,
          added: result.value.added,
          left: result.value.left,
          projectsAdded: result.value.projectsAdded,
          portfolioFailed: result.value.portfolioError !== null,
        }
      : { ran: false, code: "NOT_SET" },
  );
}
