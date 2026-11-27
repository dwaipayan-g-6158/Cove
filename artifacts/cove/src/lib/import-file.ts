/** What the import endpoints accept: a parsed .json export or the text of a browser bookmarks .html file. */
export type ImportPayload = { data: Record<string, unknown> } | { html: string };

export const IMPORT_ACCEPT = ".json,.html,.htm,application/json,text/html";

export async function readImportFile(f: File): Promise<ImportPayload> {
  const text = await f.text();
  if (/\.html?$/i.test(f.name) || /^\s*</.test(text)) {
    if (!/<a\s[^>]*href=/i.test(text)) throw new Error("That HTML file has no bookmarks in it.");
    return { html: text };
  }
  try {
    return { data: JSON.parse(text) as Record<string, unknown> };
  } catch {
    throw new Error("Cove couldn't read that file. Use a Speed Dial 2 .json export or a browser bookmarks .html file.");
  }
}
