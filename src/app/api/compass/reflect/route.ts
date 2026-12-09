import { NextResponse } from "next/server";
import { cronSecret } from "@/lib/config/env";
import { sendReflection } from "@/lib/compass/reflect";
import { reportCaught } from "@/lib/errors/report-caught";
import { cronAllowed } from "@/lib/money/keys";

// Where Vercel Cron starts Compass's nightly reflection, once each evening (vercel.json):
// it sends the recent answers to cards, and at most once a week the week's facts for an
// idea, as one Message Batch at half price (src/lib/compass/reflect.ts). Like the hourly
// run, it proves itself with the Compass job key worked out from CRON_SECRET. The
// answer says only how it went, never what the owner answered.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = cronSecret();
  if (!secret || !cronAllowed(request.headers.get("authorization"), secret)) {
    return new NextResponse(null, { status: 401 });
  }
  try {
    const result = await sendReflection(secret);
    return NextResponse.json(result, {
      status: result.sent || (result.code !== "NOT_REGISTERED" && result.code !== "TOO_MANY") ? 200 : 503,
    });
  } catch (e) {
    await reportCaught(e, { route: "/api/compass/reflect", context: "compass reflection" });
    return NextResponse.json({ sent: false, code: "FAILED" }, { status: 500 });
  }
}
