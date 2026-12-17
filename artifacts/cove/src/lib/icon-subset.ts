// Build-time helpers: Cove draws icons with Iconify, which fetches each one from a remote API the first time it is shown, so a page
// opened offline had no icons. The ones the source names are bundled instead (see the "cove-icons" plugin in vite.config.ts).

export interface IconSet {
  prefix: string;
  width?: number;
  height?: number;
  icons: Record<string, { body: string; width?: number; height?: number }>;
  aliases?: Record<string, { parent: string }>;
}

/** Every `lucide:<name>` in the text, once, sorted. */
export function lucideNamesIn(text: string): string[] {
  const names = new Set<string>();
  for (const m of text.matchAll(/lucide:([a-z0-9]+(?:-[a-z0-9]+)*)/g)) names.add(m[1]!);
  return [...names].sort();
}

/** The named icons of the set (an alias brings along the icon it points at), and the names the set does not have. */
export function lucideSubset(set: IconSet, names: string[]): { subset: IconSet; missing: string[] } {
  const icons: IconSet["icons"] = {};
  const aliases: NonNullable<IconSet["aliases"]> = {};
  const missing: string[] = [];
  for (const name of names) {
    let current: string | undefined = name;
    const seen = new Set<string>();
    while (current && !seen.has(current) && !(current in icons)) {
      seen.add(current);
      if (set.icons[current]) { icons[current] = set.icons[current]; current = undefined; }
      else if (set.aliases?.[current]) { aliases[current] = set.aliases[current]; current = set.aliases[current].parent; }
      else { missing.push(name); current = undefined; }
    }
  }
  const subset: IconSet = { prefix: set.prefix, icons };
  if (set.width) subset.width = set.width;
  if (set.height) subset.height = set.height;
  if (Object.keys(aliases).length) subset.aliases = aliases;
  return { subset, missing };
}
