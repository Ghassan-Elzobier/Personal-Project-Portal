// The portal's tools and who sees each. The nav reads this list, so adding a
// tool is one entry here plus its page.
//
// The portal has two spaces. Work is study, the renderer, the job hunt and
// client projects; Life is meals, the kitchen, the gym, the body, money and
// private to-dos. Today and Schedule belong to both, so the day's plan never
// splits in two, and Compass sits under both More menus. Mentors only ever see
// Work, and only the tools whose roles include them: never Clients or Work Asana.

export type Role = "owner" | "mentor";
export type Space = "work" | "life" | "shared";

/**
 * The heading a tool sits under in a long More menu, in the order the menu shows
 * them: planning first, since it is used most, and the portal's own tools last.
 */
export const SECTIONS = [
  { key: "plan", title: "Plan" },
  { key: "study", title: "Study" },
  { key: "work", title: "Work" },
  { key: "food", title: "Food" },
  { key: "you", title: "You" },
  { key: "portal", title: "Portal" },
] as const;
export type Section = (typeof SECTIONS)[number]["key"];

/** A More menu longer than this shows its links under section headings. */
export const MENU_HEADINGS_OVER = 8;

/**
 * A menu's links under their headings, in the sections' order and the links' own
 * order within each. A short menu, or one whose links have no sections, stays one
 * untitled group.
 */
export function menuSections<L extends { section?: Section }>(links: readonly L[]): { title?: string; links: L[] }[] {
  if (links.length <= MENU_HEADINGS_OVER || links.some((l) => !l.section)) return [{ links: [...links] }];
  return SECTIONS.map((s) => ({ title: s.title, links: links.filter((l) => l.section === s.key) })).filter(
    (g) => g.links.length > 0,
  );
}

export type Tool = {
  key:
    | "today"
    | "study"
    | "lab"
    | "library"
    | "learn"
    | "jobs"
    | "roadmap"
    | "job-hunt"
    | "tasks"
    | "schedule"
    | "compass"
    | "log"
    | "week"
    | "timeline"
    | "progress"
    | "people"
    | "clients"
    | "work-asana"
    | "claude"
    | "design"
    | "errors"
    | "meals"
    | "gym"
    | "kitchen"
    | "body"
    | "todos"
    | "recipes"
    | "money"
    | "life-settings";
  title: string;
  href: string;
  description: string;
  roles: readonly Role[];
  /** Which space's nav it is in. Shared tools are in both. */
  space: Space;
  /** Primary tools stay in view. The rest sit under More. */
  group: "primary" | "more";
  /** The heading it sits under in a long More menu. */
  section: Section;
  /** Shown to a mentor only when the owner shares this with them. */
  share?: string;
  /** The read-only version of an owner page, labelled so the owner can tell them apart. */
  mentorView?: boolean;
};

export const TOOLS: readonly Tool[] = [
  {
    key: "today",
    title: "Today",
    href: "/",
    description: "What to do now: your meals, gym and study, in order.",
    roles: ["owner"],
    space: "shared",
    group: "primary",
    section: "plan",
  },
  {
    key: "schedule",
    title: "Schedule",
    href: "/schedule",
    description: "Plan the week: tasks into time slots, plus cooking, gym and the rest.",
    roles: ["owner"],
    space: "shared",
    group: "primary",
    section: "plan",
  },
  {
    key: "compass",
    title: "Compass",
    href: "/compass",
    description: "Every suggestion Compass has, what it remembers, and phone alerts.",
    roles: ["owner"],
    space: "shared",
    group: "more",
    section: "plan",
  },
  {
    key: "study",
    title: "Study",
    href: "/study",
    description: "Work through each book and the renderer, with exercises, reviews and results.",
    roles: ["owner"],
    space: "work",
    group: "primary",
    section: "study",
  },
  {
    key: "jobs",
    title: "Jobs",
    href: "/jobs",
    description: "The roles out there, what they ask for, and how your study and projects match.",
    roles: ["owner"],
    space: "work",
    group: "primary",
    section: "work",
  },
  {
    key: "tasks",
    title: "Tasks",
    href: "/tasks",
    description: "Every project at a glance, with list and board views and the full task.",
    roles: ["owner"],
    space: "work",
    group: "primary",
    section: "plan",
  },
  {
    key: "lab",
    title: "Lab",
    href: "/lab",
    description: "How the renderer works: diagrams of its Vulkan code and shader, tied to PMPP.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "study",
  },
  {
    key: "library",
    title: "Book",
    href: "/library",
    description: "Search and read PMPP, in Vulkan words or CUDA ones.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "study",
  },
  {
    key: "learn",
    title: "Lessons",
    href: "/study/learn",
    description: "Every lesson Claude taught you, what you answered, and the graph of what you hold.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "study",
  },
  {
    key: "log",
    title: "Log a session",
    href: "/log",
    description: "Hours, stage and evidence on a task, in under a minute.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "plan",
  },
  {
    key: "week",
    title: "Sunday update",
    href: "/week",
    description: "Drafts each project's status update from the week's sessions.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "plan",
  },
  {
    key: "roadmap",
    title: "Roadmap",
    href: "/roadmap",
    description: "The study roadmap: phases, progress, pace and recall.",
    roles: ["owner", "mentor"],
    space: "work",
    group: "more",
    section: "study",
    mentorView: true,
  },
  {
    key: "job-hunt",
    title: "Job hunt",
    href: "/job-hunt",
    description: "Fields, closest roles, the skills gap and applications.",
    roles: ["owner", "mentor"],
    space: "work",
    group: "more",
    section: "work",
    share: "job-hunt",
    mentorView: true,
  },
  {
    key: "timeline",
    title: "Timeline",
    href: "/timeline",
    description: "Dated tasks and milestones across every project.",
    roles: ["owner", "mentor"],
    space: "work",
    group: "more",
    section: "plan",
  },
  {
    key: "progress",
    title: "Progress",
    href: "/progress",
    description: "Read-only progress for each project, as mentors see it.",
    roles: ["owner", "mentor"],
    space: "work",
    group: "more",
    section: "work",
  },
  {
    key: "people",
    title: "People",
    href: "/people",
    description: "Who can sign in, and which projects each mentor sees.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "work",
  },
  {
    key: "clients",
    title: "Clients",
    href: "/clients",
    description: "Software you build for other people: each project's stage, next milestone and money, for you alone.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "work",
  },
  {
    key: "work-asana",
    title: "Work Asana",
    href: "/work-asana",
    description: "Your own tasks and milestones from your job's Asana, read live and changed there, for you alone.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "work",
  },
  {
    key: "claude",
    title: "Claude",
    href: "/claude",
    description: "Plan, schedule and log by asking Claude, from the Claude app.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "portal",
  },
  {
    key: "design",
    title: "Design",
    href: "/design",
    description: "The colours, type and shared components every page is built from.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "portal",
  },
  {
    key: "errors",
    title: "Errors",
    href: "/errors",
    description: "Errors the live portal hit, and the bug fixes they became.",
    roles: ["owner"],
    space: "work",
    group: "more",
    section: "portal",
  },
  {
    key: "meals",
    title: "Meals",
    href: "/life",
    description: "This week's menu, cooking and every meal, sized to your target.",
    roles: ["owner"],
    space: "life",
    group: "primary",
    section: "food",
  },
  {
    key: "gym",
    title: "Gym",
    href: "/life/gym",
    description: "Today's session with every target filled in, and the bench forecast.",
    roles: ["owner"],
    space: "life",
    group: "primary",
    section: "you",
  },
  {
    key: "kitchen",
    title: "Kitchen",
    href: "/life/kitchen",
    description: "The Sainsbury's basket, the fridge and freezer, and the cupboard.",
    roles: ["owner"],
    space: "life",
    group: "primary",
    section: "food",
  },
  {
    key: "body",
    title: "Body",
    href: "/life/body",
    description: "Weigh-ins, the trend, targets that learn, and the week's effort.",
    roles: ["owner"],
    space: "life",
    group: "primary",
    section: "you",
  },
  {
    key: "todos",
    title: "To-dos",
    href: "/life/todos",
    description: "Personal admin, errands and deadlines, for you alone, on Today when they are due.",
    roles: ["owner"],
    space: "life",
    group: "more",
    section: "plan",
  },
  {
    key: "recipes",
    title: "Recipes",
    href: "/life/recipes",
    description: "Every recipe, with your food rules applied and your ratings.",
    roles: ["owner"],
    space: "life",
    group: "more",
    section: "food",
  },
  {
    key: "money",
    title: "Money",
    href: "/life/money",
    description: "Your bank balance from Lunch Flow, kept fresh through the day.",
    roles: ["owner"],
    space: "life",
    group: "more",
    section: "you",
  },
  {
    key: "life-settings",
    title: "Life settings",
    href: "/life/settings",
    description: "Body, goal, food rules, routine and gym.",
    roles: ["owner"],
    space: "life",
    group: "more",
    section: "you",
  },
];

export function toolsFor(role: Role): Tool[] {
  return TOOLS.filter((t) => t.roles.includes(role));
}
