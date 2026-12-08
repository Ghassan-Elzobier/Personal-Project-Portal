import { NextResponse } from "next/server";
import { cronSecret } from "@/lib/config/env";
import { collectReflection } from "@/lib/compass/reflect";
import { reportCaught } from "@/lib/errors/report-caught";
import { cronAllowed } from "@/lib/money/keys";

// Where Vercel Cron collects the nightly reflection, once each morning before the first
// run (vercel.json): every batch that has ended is checked by code, its facts stored in
// Compass's memory and its idea stored as a card; one still running waits for the next
// morning (src/lib/compass/reflect.ts). The answer gives counts only, never a fact.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = cronSecret();
  if (!secret || !cronAllowed(request.headers.get("authorization"), secret)) {
    return new NextResponse(null, { status: 401 });
  }
  try {
    const result = await collectReflection(secret);
    return NextResponse.json(result, { status: "code" in result ? 503 : 200 });
  } catch (e) {
    await reportCaught(e, { route: "/api/compass/collect", context: "compass collection" });
    return NextResponse.json({ code: "FAILED" }, { status: 500 });
  }
}
