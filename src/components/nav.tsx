import Link from "next/link";
import { cookies } from "next/headers";
import { getAccess } from "@/lib/auth/access";
import { timeZone, usesAsana } from "@/lib/config/env";
import { toolsFor, type Space } from "@/lib/config/tools";
import { dateIn } from "@/lib/dates/week";
import { NavLinks, SpaceSwitch, TabBar, type NavSpaces } from "./nav-links";
import { QuickAdd } from "./quick-add";
import { TodoQuickAdd } from "./todos";
import { SessionPill } from "./session-timer";
import { now } from "@/lib/dates/clock";
import { PortalMark } from "./portal-mark";

export const SPACE_COOKIE = "portal-space";

function Brand() {
  return (
    <Link
      href="/"
      className="flex shrink-0 items-center gap-1 text-xl font-bold text-muted transition-colors hover:text-white sm:gap-2"
    >
      <PortalMark className="size-5.25 sm:size-7" />
      <span>
        Ghassan<span className="text-lavender">.</span>portal
      </span>
    </Link>
  );
}

function Bar({ children }: { children?: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-20 w-full bg-primary/80 backdrop-blur-lg">
      <div className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center justify-between gap-x-3 gap-y-2 c-space py-2 sm:gap-x-4">
        <Brand />
        {children}
      </div>
    </div>
  );
}

export async function Nav() {
  const access = await getAccess();
  if (!access) return <Bar />;

  const owner = access.role === "owner";
  const canAdd = owner && !usesAsana();
  const tools = toolsFor(access.role)
    .filter((t) => !["tasks", "study", "learn", "jobs", "roadmap", "job-hunt"].includes(t.key) || !usesAsana())
    .filter((t) => !t.share || access.shares.includes(t.share));
  const title = (t: (typeof tools)[number]) => (owner && t.mentorView ? `${t.title} (mentor view)` : t.title);
  const link = (t: (typeof tools)[number]) => ({ href: t.href, title: title(t), section: t.section });
  const pick = (space: Space, group: "primary" | "more") =>
    tools.filter((t) => t.space === space && t.group === group).map(link);

  if (!owner) {
    // A mentor has only a handful of places, so all of them stay in view, and there is no Life.
    const all = [{ href: "/", title: "Home" }, ...tools.map(link)];
    const spaces: NavSpaces = { shared: [], work: { primary: all, more: [] }, life: { primary: [], more: [] } };
    return (
      <>
        <Bar>
          <NavLinks spaces={spaces} initial="work" canAdd={false} canAddTodo={false} />
        </Bar>
        <TabBar spaces={spaces} initial="work" canAdd={false} canAddTodo={false} />
      </>
    );
  }

  // Shared places that are used less (Compass) sit at the top of both More menus.
  const sharedMore = pick("shared", "more");
  const spaces: NavSpaces = {
    shared: pick("shared", "primary"),
    work: { primary: pick("work", "primary"), more: [...sharedMore, ...pick("work", "more")] },
    life: { primary: pick("life", "primary"), more: [...sharedMore, ...pick("life", "more")] },
  };
  const stored = (await cookies()).get(SPACE_COOKIE)?.value;
  const initial = stored === "life" ? "life" : "work";

  return (
    <>
      <Bar>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-2">
          <SessionPill />
          <SpaceSwitch initial={initial} />
          <NavLinks spaces={spaces} initial={initial} canAdd={canAdd} canAddTodo />
        </div>
      </Bar>
      <TabBar spaces={spaces} initial={initial} canAdd={canAdd} canAddTodo />
      <QuickAdd today={dateIn(now(), timeZone())} />
      <TodoQuickAdd today={dateIn(now(), timeZone())} />
    </>
  );
}
