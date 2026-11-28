import type { ReactNode } from "react";
import type { AffordCheck } from "@/lib/money/displaces";

const VERDICT: Record<AffordCheck["verdict"], string> = {
  fits: "text-mint",
  tight: "text-sand",
  out: "text-coral",
  unknown: "text-muted",
};

/**
 * The answer to "Can I afford it?": the verdict in its colour, then what the purchase
 * pushes back. Money's This week card and the planned-purchase form both show it, so
 * the two ways to ask always say the same thing. Children go below (the ways to pay).
 */
export function AffordAnswer({
  check,
  displaces,
  children,
}: {
  check: Pick<AffordCheck, "verdict" | "reason">;
  displaces: string;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-2 rounded-xl bg-white/5 p-3 text-sm">
      <p className={VERDICT[check.verdict]}>{check.reason}</p>
      {displaces && <p className="text-muted">{displaces}</p>}
      {children}
    </div>
  );
}
