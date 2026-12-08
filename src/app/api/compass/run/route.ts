import { NextResponse } from "next/server";
import { cronSecret } from "@/lib/config/env";
import { runCompass } from "@/lib/compass/run";
import { reportCaught } from "@/lib/errors/report-caught";
import { cronAllowed } from "@/lib/money/keys";

// Where Vercel Cron starts a Compass run, every hour through the day (vercel.json); the
// run acts at about 07:30, 12:30 and 19:30 the owner's time, and between them only
// after an event (src/lib/compass/runs.ts). It has no browser session: Vercel sends
// CRON_SECRET, and the run proves itself to the database with a key worked out from
// it, which reads as the owner only read-only and stores only Compass's cards. A run
// that fails is reported to error tracking; the pages never wait on runs.
// The answer says only how the run went, never a card's text.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = cronSecret();
  if (!secret || !cronAllowed(request.headers.get("authorization"), secret)) {
    return new NextResponse(null, { status: 401 });
  }
  try {
    const result = await runCompass(secret);
    return NextResponse.json(result, { status: result.ran || result.code === "NOT_NOW" ? 200 : 503 });
  } catch (e) {
    await reportCaught(e, { route: "/api/compass/run", context: "compass run" });
    return NextResponse.json({ ran: false, code: "FAILED" }, { status: 500 });
  }
}
