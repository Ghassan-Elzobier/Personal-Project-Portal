// Which of your work to put first when you apply for a role. One unit or project often
// covers several requirements, so the work is grouped and ranked by what it covers.
// Rules only: the same fit always gives the same list.

import { EVIDENCED_FROM, type Fit, type RequirementView } from "./match.ts";

export type Lead = {
  label: string;
  href: string | null;
  /** The best evidence level this work is listed at. */
  level: number;
  /** Must-have skills it covers, in the advert's order. */
  must: string[];
  /** Also-wanted skills it covers, in the advert's order. */
  soft: string[];
};

const MAX = 3;

/** Up to three pieces of work, most must-haves covered first, then level, then also-wanted. */
export function leadWith(fit: Pick<Fit, "must" | "soft">): Lead[] {
  const leads = new Map<string, Lead>();
  const add = (views: readonly RequirementView[], into: "must" | "soft") => {
    for (const view of views) {
      if (view.status !== "evidenced") continue;
      // Reading alone is not something to lead with, even beside work that is.
      for (const item of view.standing.evidence.filter((e) => e.level >= EVIDENCED_FROM)) {
        const key = `${item.label}\u0000${item.href ?? ""}`;
        const lead = leads.get(key) ?? { label: item.label, href: item.href, level: 0, must: [], soft: [] };
        lead.level = Math.max(lead.level, item.level);
        if (!lead.must.includes(view.name) && !lead.soft.includes(view.name)) lead[into].push(view.name);
        leads.set(key, lead);
      }
    }
  };
  add(fit.must, "must");
  add(fit.soft, "soft");
  return [...leads.values()]
    .sort((a, b) => b.must.length - a.must.length || b.level - a.level || b.soft.length - a.soft.length)
    .slice(0, MAX);
}

/** "A, B and C". */
export const joinNames = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");

/** One line per piece of work, as plain text. Only a public web link is kept; one inside the portal is left out. */
export function leadText(leads: readonly Lead[], levelName: (level: number) => string): string {
  return leads
    .map((l) => {
      const link = l.href && /^https?:\/\//i.test(l.href) ? ` ${l.href}` : "";
      return `${l.label} (${levelName(l.level)}): ${joinNames([...l.must, ...l.soft])}${link}`;
    })
    .join("\n");
}
