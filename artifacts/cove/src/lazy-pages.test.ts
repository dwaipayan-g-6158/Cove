import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// A page imported statically from anywhere ends up in the entry script. The lazy pages are the ones lib/lazy-pages.ts imports on demand;
// the pages that must stay in the entry script (what opens first) are listed here.
const SRC = path.dirname(fileURLToPath(import.meta.url));
const PAGES = path.join(SRC, "pages");
const EAGER = ["home", "spotlight-page", "public", "recover", "not-found"];

const lazyPagesSource = readFileSync(path.join(SRC, "lib", "lazy-pages.ts"), "utf8");
const LAZY = [...lazyPagesSource.matchAll(/import\("@\/pages\/([\w-]+)"\)/g)].map((m) => m[1]!);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

/** Page modules a file imports with a static import (including a bare `import "x"`), as names under src/pages. */
function staticPageImports(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const found: string[] = [];
  for (const m of text.matchAll(/^\s*(?:import|export)\s[^;]*?(?:from\s+)?["']([^"']+)["']/gm)) {
    const spec = m[1]!;
    const resolved = spec.startsWith("@/") ? path.join(SRC, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(file), spec) : null;
    if (resolved && path.dirname(resolved) === PAGES) found.push(path.basename(resolved));
  }
  return found;
}

describe("lazy pages", () => {
  it("lists the ten page modules that load on demand", () => {
    assert.deepEqual([...LAZY].sort(), ["assistant", "collections", "health", "import", "inbox", "library", "rediscover", "restore", "settings", "vault"]);
  });

  for (const page of LAZY) {
    it(`${page} is imported statically by no file`, () => {
      const offenders = sourceFiles(SRC).filter((f) => staticPageImports(f).includes(page)).map((f) => path.relative(SRC, f));
      assert.deepEqual(offenders, [], "these files pull @/pages/" + page + " into the entry script");
    });
  }

  for (const page of EAGER) {
    it(`${page} stays in the entry script`, () => {
      assert.ok(staticPageImports(path.join(SRC, "App.tsx")).includes(page), "App.tsx must import @/pages/" + page + " statically");
    });
  }
});
