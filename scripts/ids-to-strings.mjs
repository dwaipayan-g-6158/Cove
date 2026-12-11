// One-off: Data Store ROWIDs exceed Number.MAX_SAFE_INTEGER, so every id in
// the OpenAPI spec becomes a digit string. Run: node scripts/ids-to-strings.mjs
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../lib/api-spec/openapi.yaml", import.meta.url);
const ID = String.raw`(id|[a-zA-Z]+Id)`;
const IDS = String.raw`(ids|[a-zA-Z]+Ids|mergeIds)`;
const STR = `type: string, pattern: "^[0-9]{1,20}$"`;
let lines = readFileSync(file, "utf8").split(/\r?\n/);
let changed = 0;
const sub = (i, re, rep) => {
  const next = lines[i].replace(re, rep);
  if (next !== lines[i]) { lines[i] = next; changed++; }
};

for (let i = 0; i < lines.length; i++) {
  // path/query params: - { name: id, in: path, ... schema: { type: integer } }
  sub(i, new RegExp(String.raw`(name: ${ID}, in: (?:path|query).*schema: \{ )type: integer( \})`), `$1${STR}$3`);
  // properties: id: { type: integer } / groupId: { type: ["integer", "null"] }
  sub(i, new RegExp(String.raw`^(\s+${ID}: \{ )type: integer( \})`), `$1${STR}$3`);
  sub(i, new RegExp(String.raw`^(\s+${ID}: \{ )type: \["integer", "null"\]( \})`), `$1type: ["string", "null"]$3`);
  // block form:  restorePointId:\n  type: integer
  if (new RegExp(String.raw`^\s+${ID}:\s*$`).test(lines[i]) && /^\s+type: integer\s*$/.test(lines[i + 1] ?? "")) {
    lines[i + 1] = lines[i + 1].replace("type: integer", "type: string"); changed++;
  }
  // arrays: ids:\n type: array\n items: { type: integer }
  if (new RegExp(String.raw`^\s+${IDS}:\s*$`).test(lines[i])) {
    for (let j = i + 1; j <= i + 3 && j < lines.length; j++) {
      if (/items: \{ type: integer \}/.test(lines[j])) { lines[j] = lines[j].replace("type: integer", "type: string"); changed++; break; }
    }
  }
}
writeFileSync(file, lines.join("\n"));
console.log(`converted ${changed} id types`);
