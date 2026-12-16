import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// A page imported statically from App.tsx lands in the entry script. These are the pages that load on demand, and the ones that must not.
const LAZY = ["inbox", "library", "collections", "rediscover", "health", "assistant", "restore", "import", "settings", "vault"];
const EAGER = ["home", "spotlight-page", "public", "recover", "not-found"];

const app = readFileSync(fileURLToPath(new URL("./App.tsx", import.meta.url)), "utf8");
const staticImport = (page: string) => new RegExp(String.raw`^import\s[^;]*\sfrom\s+["']@/pages/${page}["']`, "m").test(app);

describe("App.tsx page imports", () => {
  for (const page of LAZY) {
    it(`loads ${page} on demand`, () => assert.equal(staticImport(page), false, "@/pages/" + page + " is imported statically"));
  }
  for (const page of EAGER) {
    it(`keeps ${page} in the entry script`, () => assert.equal(staticImport(page), true, "@/pages/" + page + " must stay a static import"));
  }
});
