// Compass's engine runs on the server. Whatever a "use client" file imports goes to the
// phone, with everything that module imports, so one constant borrowed from memory.ts
// once shipped every signal, the study plans and the money code to /compass/memory
// (#384). This fails when a client file imports the engine, directly or one level down.
// A "use server" file is not followed: the client gets only a reference to its actions.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const SRC = resolve(import.meta.dirname, "../..");
const ENGINE = ["compose", "collect", "memory", "watches", "run", "reflect"].map((m) => `lib/compass/${m}`);

/** True for a path under src (no extension) that is part of Compass's engine. */
function isEngine(path: string): boolean {
  return ENGINE.includes(path) || path.startsWith("lib/compass/signals/");
}

/** The specifiers a module imports or re-exports at runtime; type-only ones are skipped. */
function runtimeImports(source: string): string[] {
  const out: string[] = [];
  const re = /^\s*(import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/gm;
  for (const m of source.matchAll(re)) if (!m[2]) out.push(m[3]);
  for (const m of source.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) out.push(m[1]);
  return out;
}

/** A specifier as a path under src without its extension, or null for a package. */
function underSrc(spec: string, from: string): string | null {
  let abs: string;
  if (spec.startsWith("@/")) abs = join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) abs = resolve(dirname(from), spec);
  else return null;
  return relative(SRC, abs).replace(/\.(tsx?|mjs|js)$/, "");
}

function fileOf(path: string): string | null {
  for (const ext of [".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const file = join(SRC, path + ext);
    if (existsSync(file)) return file;
  }
  return null;
}

const directive = (source: string, name: string) => new RegExp(`^\\s*["']${name}["']`).test(source);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !name.endsWith(".test.ts") ? [full] : [];
  });
}

/** Each engine module a client file reaches, as "file -> via -> engine". */
function engineReached(file: string, source: string): string[] {
  const found: string[] = [];
  for (const spec of runtimeImports(source)) {
    const path = underSrc(spec, file);
    if (!path) continue;
    if (isEngine(path)) {
      found.push(`${relative(SRC, file)} -> ${path}`);
      continue;
    }
    const next = fileOf(path);
    if (!next) continue;
    const nextSource = readFileSync(next, "utf8");
    if (directive(nextSource, "use server")) continue;
    for (const inner of runtimeImports(nextSource)) {
      const innerPath = underSrc(inner, next);
      if (innerPath && isEngine(innerPath)) found.push(`${relative(SRC, file)} -> ${path} -> ${innerPath}`);
    }
  }
  return found;
}

test("no client file imports Compass's engine, directly or one level down", () => {
  const clients = sourceFiles(SRC).filter((f) => directive(readFileSync(f, "utf8"), "use client"));
  assert.ok(clients.length > 10, "found the client files");
  const reached = clients.flatMap((f) => engineReached(f, readFileSync(f, "utf8")));
  assert.deepEqual(reached, []);
});

test("the check catches the import that once shipped the engine to /compass/memory", () => {
  const file = join(SRC, "app/compass/memory/memory-view.tsx");
  const before = `"use client";
import { FACT_MAX, type Remembered } from "@/lib/compass/memory";
import { WATCHES, type Watch } from "@/lib/compass/watches";
import { deleteFact } from "./actions";`;
  assert.deepEqual(engineReached(file, before), [
    "app/compass/memory/memory-view.tsx -> lib/compass/memory",
    "app/compass/memory/memory-view.tsx -> lib/compass/watches",
  ]);
});

test("one level down is caught, and type-only imports are not", () => {
  const file = join(SRC, "app/compass/example.tsx");
  // fact.ts has no imports, so reaching memory.ts must come through a module that has.
  assert.deepEqual(engineReached(file, `import { x } from "@/lib/compass/fact";`), []);
  assert.deepEqual(engineReached(file, `import type { Remembered } from "@/lib/compass/memory";`), []);
  assert.deepEqual(engineReached(file, `import { y } from "@/lib/portal/compass-memory";`), [
    "app/compass/example.tsx -> lib/portal/compass-memory -> lib/compass/memory",
    "app/compass/example.tsx -> lib/portal/compass-memory -> lib/compass/watches",
  ]);
  assert.deepEqual(
    runtimeImports(`export { a } from "./a";\nexport type { B } from "./b";\nconst c = import("./c");`),
    ["./a", "./c"],
  );
});
