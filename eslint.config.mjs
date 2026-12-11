// Lint rules are the factory's cheapest sensors: they run on every edit (the
// Claude hooks), every commit and every pull request. Each custom message is
// written for whoever reads it next, human or agent, and says what to do
// instead. Existing breaches live in eslint-suppressions.json: new code must
// follow every rule, and the refactor queue works the old ones off (docs/FACTORY.md).
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import betterTailwind from "eslint-plugin-better-tailwindcss";
import path from "node:path";

// Class names that are not Tailwind utilities on purpose: CSS hooks styled in
// globals.css (the portal mark's among them), and named groups and peers.
const NOT_TAILWIND = [
  "sheet",
  "nav-progress",
  "portal-mark",
  "portal-arms",
  "portal-speck",
  "portal-star",
  "^portal-sparkle(-[12])?$",
  "^group/.+$",
  "^peer/.+$",
];

const DOMAINS = [
  "ai",
  "auth",
  "calendar",
  "ci",
  "config",
  "dates",
  "errors",
  "jobs",
  "lab",
  "library",
  "life",
  "money",
  "rnd",
  "study",
  "tasks",
  "tutor",
];

// Production errors become public GitHub issues, and the error tracker can only
// remove values that sit in quotes (src/lib/errors/report.ts). So a value in an
// error message goes in quotes, unless it passes along another error's message
// or a status code, which carry nothing personal.
const PASSES_ON = /(message|error|status|code)$/i;
const passesOn = (node) => {
  if (node.type === "Literal") return true;
  if (node.type === "Identifier") return PASSES_ON.test(node.name);
  if (node.type === "MemberExpression") return !node.computed && PASSES_ON.test(node.property.name);
  if (node.type === "ChainExpression") return passesOn(node.expression);
  if (node.type === "LogicalExpression") return passesOn(node.left) && passesOn(node.right);
  return false;
};
const quotedErrorValues = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      unquoted:
        "Put {{value}} in quotes ('${…}'): production errors become public GitHub issues, and the error tracker only removes values in quotes (src/lib/errors/report.ts).",
    },
  },
  create(context) {
    const check = (node) => {
      const name = node.callee.type === "Identifier" ? node.callee.name : "";
      const message = node.arguments[0];
      if (!/Error$/.test(name) || message?.type !== "TemplateLiteral") return;
      message.expressions.forEach((value, i) => {
        const before = message.quasis[i].value.cooked ?? "";
        const after = message.quasis[i + 1].value.cooked ?? "";
        const quoted = /['"‘“`]$/.test(before) && /^['"’”`]/.test(after);
        if (!quoted && !passesOn(value)) {
          context.report({ node: value, messageId: "unquoted", data: { value: context.sourceCode.getText(value) } });
        }
      });
    };
    return { NewExpression: check, CallExpression: check };
  },
};

// Compass (src/lib/compass) suggests and the owner acts: a card's action is run by
// the owner's tap through the existing server action, never by Compass code. So
// Compass may import only what reads (.claude/rules/compass.md).
// - From src/lib/portal, only what COMPASS_PORTAL_READS lists: "*" for a module that
//   only reads, or the value names it may take from a module that also writes. A
//   module or name not listed counts as a write, so a new write is blocked by default.
// - Money is read-only, and denied by default the same way: from src/lib/money,
//   only what COMPASS_MONEY_READS lists. The pure logic modules and load (which only
//   reads) are "*"; from store, only its reads. A Money module not listed, such as
//   engine, sync, operations, lunchflow or connector, counts as a write.
// Type-only imports are always allowed: a type never changes data.
const COMPASS_PORTAL_READS = {
  attention: "*",
  "attention-load": "*",
  "calendar-attention": "*",
  data: "*",
  day: "*",
  lanes: "*",
  "life-plan": "*",
  money: "*",
  schedule: "*",
  stats: "*",
  "study-week": "*",
  "to-plan": "*",
  "week-reads": "*",
  "jobs-claude": ["applications", "NEXT_ACTION_MAX"],
};
const COMPASS_MONEY_READS = {
  allocate: "*",
  autopilot: "*",
  budget: "*",
  charts: "*",
  checkin: "*",
  displaces: "*",
  feed: "*",
  forecast: "*",
  keys: "*",
  "left-out": "*",
  load: "*",
  map: "*",
  median: "*",
  moves: "*",
  ongoing: "*",
  plan: "*",
  prompts: "*",
  recurring: "*",
  state: "*",
  statement: "*",
  subscriptions: "*",
  suggest: "*",
  summary: "*",
  takehome: "*",
  store: ["MoneyStoreError", "readBudget", "readMoney", "readTransactions"],
};
const SRC = path.join(import.meta.dirname, "src");
/** The names Compass may import from a module ("*": all), or null when the module is not limited. */
function compassAllowed(specifier, filename) {
  const target = specifier.startsWith("@/")
    ? path.join(SRC, specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(filename), specifier)
      : null;
  if (!target) return null;
  const [layer, module, ...rest] = path
    .relative(path.join(SRC, "lib"), target)
    .replace(/\.tsx?$/, "")
    .split(path.sep);
  if (rest.length > 0 || !module) return null;
  if (layer === "portal") return COMPASS_PORTAL_READS[module] ?? [];
  if (layer === "money") return COMPASS_MONEY_READS[module] ?? [];
  return null;
}
const compassReadOnly = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      write:
        "Compass never writes: '{{name}}' from {{module}} is not listed as a read. Make it the card's action, which the owner's tap runs through the existing server action; if it truly only reads, list it in COMPASS_PORTAL_READS or COMPASS_MONEY_READS in eslint.config.mjs (.claude/rules/compass.md).",
    },
  },
  create(context) {
    const check = (source, names, node) => {
      if (source?.type !== "Literal" || typeof source.value !== "string") return;
      const allowed = compassAllowed(source.value, context.filename);
      if (allowed === null || allowed === "*") return;
      for (const name of names) {
        if (!allowed.includes(name)) {
          context.report({ node, messageId: "write", data: { name, module: source.value } });
        }
      }
    };
    const nameOf = (id) => (id.type === "Identifier" ? id.name : String(id.value));
    return {
      ImportDeclaration(node) {
        if (node.importKind === "type") return;
        const names = node.specifiers
          .filter((s) => s.importKind !== "type")
          .map((s) =>
            s.type === "ImportSpecifier" ? nameOf(s.imported) : s.type === "ImportDefaultSpecifier" ? "default" : "*",
          );
        check(node.source, names, node);
      },
      ExportNamedDeclaration(node) {
        if (!node.source || node.exportKind === "type") return;
        const names = node.specifiers.filter((s) => s.exportKind !== "type").map((s) => nameOf(s.local));
        check(node.source, names, node);
      },
      ExportAllDeclaration(node) {
        if (node.exportKind !== "type") check(node.source, ["*"], node);
      },
      ImportExpression(node) {
        check(node.source, ["*"], node);
      },
    };
  },
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,

  // Design system: the palette, type scale and components live in
  // src/app/globals.css and src/components/ui.tsx. See docs/DESIGN.md.
  {
    files: ["src/**/*.tsx"],
    plugins: { "better-tailwindcss": betterTailwind },
    settings: { "better-tailwindcss": { entryPoint: "src/app/globals.css" } },
    rules: {
      "better-tailwindcss/no-unknown-classes": ["error", { ignore: NOT_TAILWIND }],
      "better-tailwindcss/no-conflicting-classes": "error",
      "better-tailwindcss/no-duplicate-classes": "error",
      "better-tailwindcss/no-deprecated-classes": "error",
      "better-tailwindcss/enforce-canonical-classes": "error",
      "better-tailwindcss/no-restricted-classes": [
        "error",
        {
          restrict: [
            {
              pattern: "^(.*:)?text-\\[\\d+(\\.\\d+)?px\\]$",
              message:
                "One-off font size. Use a step of the type scale in globals.css @theme; if none fits, add a token there so every page shares it (docs/DESIGN.md).",
            },
            {
              pattern:
                "^(.*:)?(bg|text|fill|stroke|border|ring|outline|from|via|to|shadow|decoration)-\\[#[0-9a-fA-F]{3,8}\\]$",
              message:
                "Raw hex colour. Use a palette token from globals.css @theme (aqua, mint, coral, sand, …); add a token there if the palette lacks it.",
            },
            {
              pattern: "^(.*:)?(text|fill|stroke|placeholder)-neutral-(200|300|400|500)$",
              message:
                "Raw grey for text. Use the text role that says why it is grey: bright, body, muted or faint (globals.css @theme, docs/DESIGN.md).",
            },
          ],
        },
      ],
    },
  },

  // Architecture: see docs/ARCHITECTURE.md for the layers these rules keep.
  {
    files: ["src/app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/lib/tasks/native", "@/lib/tasks/asana"],
              message:
                "Pages never import a task backend, or TASK_BACKEND=asana breaks. Import from @/lib/tasks/tracker or a @/lib/portal function instead.",
            },
            {
              group: ["@/lib/supabase/session"],
              message: "Only src/proxy.ts refreshes the session. Pages use @/lib/supabase/server.",
            },
          ],
        },
      ],
    },
  },
  {
    files: DOMAINS.map((d) => `src/lib/${d}/**/*.ts`),
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/connector/*", "@/lib/connector/*"],
              message:
                "Domain code must not depend on the Claude connector (it creates a cycle: the connector calls the domains). Choosing the database client belongs in src/lib/supabase.",
            },
            {
              group: ["**/portal/*", "@/lib/portal/*"],
              message:
                "Domain code sits below the portal layer and must not import it. Move the shared piece down into the domain, or into src/lib/dates or src/lib/config.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/lib/compass/**/*.{ts,tsx}"],
    plugins: { compass: { rules: { "read-only": compassReadOnly } } },
    rules: { "compass/read-only": "error" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      // A file-level import cycle makes load order matter and hides coupling.
      "import/no-cycle": ["error", { ignoreExternal: true }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.ts"],
    plugins: { portal: { rules: { "quoted-error-values": quotedErrorValues } } },
    rules: { "portal/quoted-error-values": "error" },
  },

  globalIgnores([
    ".next/**",
    "node_modules/**",
    "supabase/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
    ".claude/worktrees/**",
  ]),
]);
