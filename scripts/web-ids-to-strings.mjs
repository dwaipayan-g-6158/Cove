// One-off codemod: the web app's id types follow the API, which now sends ids
// as digit strings (Data Store ROWIDs). Run: node scripts/web-ids-to-strings.mjs
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../artifacts/cove/src/", import.meta.url);
const files = [
  "components/common.tsx", "components/dial-dialogs.tsx", "components/group-dialogs.tsx",
  "components/shell.tsx", "components/spotlight/panel.tsx", "components/spotlight/commands.ts",
  "lib/cove.ts", "lib/undo.ts", "lib/search/results.ts", "lib/search/use-search.ts",
  "pages/assistant.tsx", "pages/collections.tsx", "pages/health.tsx", "pages/home.tsx",
  "pages/import.tsx", "pages/inbox.tsx", "pages/library.tsx", "pages/restore.tsx", "pages/settings.tsx",
];
const rules = [
  [/useState<Set<number>>/g, "useState<Set<string>>"],
  [/Set<number>/g, "Set<string>"],
  [/useState<number\[\]/g, "useState<string[]"],
  [/useState<number \| null>/g, "useState<string | null>"],
  [/\b(id|dialId|groupId|collectionId|activeId|stableTopId|activeWorkspaceId)(\??): number/g, "$1$2: string"],
  [/\b(ids|existing|dialIds)(\??): (readonly )?number\[\]/g, "$1$2: $3string[]"],
  [/readHidden\(\): number\[\]/g, "readHidden(): string[]"],
  [/\{ id: number; name/g, "{ id: string; name"],
  [/pick\("(groupId|collectionId)", Number\(v\)\)/g, 'pick("$1", v)'],
  [/: Number\(g\)/g, ": g"],
  [/collectionId: Number\(c\)/g, "collectionId: c"],
  [/: Number\(form\.groupId\)/g, ": form.groupId"],
  [/const id = Number\(params\.id\);/g, 'const id = String(params.id ?? "");'],
  [/Number\(localStorage\.getItem\(([^)]*)\)\) \|\| /g, "localStorage.getItem($1) || "],
  [/Number\(e\.(active|over)\.id\)/g, "String(e.$1.id)"],
  [/Number\(overId\.slice\(2\)\)/g, "overId.slice(2)"],
  [/selectGroup\(Number\(v\)\)/g, "selectGroup(v)"],
];
for (const f of files) {
  const url = new URL(f, root);
  const before = readFileSync(url, "utf8");
  let after = before;
  for (const [re, rep] of rules) after = after.replace(re, rep);
  if (after !== before) { writeFileSync(url, after); console.log("updated", f); }
}
