import { normalizeInputUrl } from "./urls";
import type { Snapshot } from "./snapshot";

// Tolerant parsers for Speed Dial 2 exports (several historical shapes) and Cove exports.

export interface ImportedDial {
  url: string;
  title: string | null;
  thumbnail: string | null; // remote URL or data: URI from the export
  visits: number;
  position: number;
  createdAt: Date | null;
  // Present for Cove exports, which already carry Cove's own metadata.
  ref?: number;
  tags?: string[];
  category?: string | null;
  contentType?: string | null;
  description?: string | null;
  pinned?: boolean;
  lastVisitedAt?: Date | null;
}

export interface ImportedGroup {
  key: string;
  name: string;
  position: number;
  color: string | null;
  dials: ImportedDial[];
}

export interface ParsedImport {
  format: "Speed Dial 2" | "Cove" | "Generic bookmarks";
  groups: ImportedGroup[];
  invalidUrls: number;
  cove?: Snapshot;
  settings?: Record<string, unknown>;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Values in some exports are JSON strings (localStorage dumps); unwrap them. */
function unwrap(v: unknown): unknown {
  if (typeof v === "string") {
    const s = v.trim();
    if ((s.startsWith("{") && s.endsWith("}")) || (s.startsWith("[") && s.endsWith("]"))) {
      try {
        return JSON.parse(s);
      } catch {
        return v;
      }
    }
  }
  return v;
}

function str(...vals: unknown[]): string | null {
  for (const v of vals) if (typeof v === "string" && v.trim()) return v.trim();
  return null;
}

function num(...vals: unknown[]): number | null {
  for (const v of vals) {
    const n = typeof v === "string" ? Number(v) : v;
    if (typeof n === "number" && Number.isFinite(n)) return n;
  }
  return null;
}

function toCollection(v: unknown): Obj[] {
  const u = unwrap(v);
  if (Array.isArray(u)) return u.map(unwrap).filter(isObj);
  if (isObj(u)) {
    return Object.entries(u)
      .map(([k, val]) => {
        const x = unwrap(val);
        return isObj(x) ? ({ __key: k, ...x } as Obj) : null;
      })
      .filter((x): x is Obj => x !== null);
  }
  return [];
}

function looksLikeDial(o: Obj): boolean {
  return typeof str(o.url, o.href, o.link, o.uri) === "string";
}

function dialFrom(o: Obj, i: number, counter: { invalid: number }): ImportedDial | null {
  const raw = str(o.url, o.href, o.link, o.uri);
  if (!raw) return null;
  const url = normalizeInputUrl(raw);
  if (!url) {
    counter.invalid++;
    return null;
  }
  const thumbRaw = str(o.thumbnail, o.thumbUrl, o.thumb, o.image, o.preview, o.screenshot, o.logo, o.icon);
  const thumbnail =
    thumbRaw && (/^https?:\/\//i.test(thumbRaw) || /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(thumbRaw)) ? thumbRaw : null;
  return {
    url,
    title: str(o.title, o.name, o.label, o.text),
    thumbnail,
    visits: Math.max(0, Math.round(num(o.visits, o.visitCount, o.clicks, o.views) ?? 0)),
    position: num(o.position, o.idx, o.index, o.order, o.ts_position) ?? i,
    createdAt: toDate(o.ts_created ?? o.created ?? o.createdAt ?? o.dateAdded ?? o.date_added ?? o.added),
  };
}

/** Accepts ISO strings, epoch seconds, epoch ms and Chrome microseconds. */
function toDate(v: unknown): Date | null {
  if (v === undefined || v === null || v === "") return null;
  let d: Date | null = null;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null;
  if (n !== null) {
    if (n > 1e15) d = new Date(n / 1000 - 11644473600000); // Chrome/WebKit microseconds since 1601
    else if (n > 1e11) d = new Date(n);
    else if (n > 1e8) d = new Date(n * 1000);
  } else if (typeof v === "string") {
    const t = Date.parse(v);
    if (!Number.isNaN(t)) d = new Date(t);
  }
  if (!d || Number.isNaN(d.getTime())) return null;
  const year = d.getFullYear();
  return year >= 1995 && d.getTime() <= Date.now() + 86400000 ? d : null;
}

function groupKeyOf(o: Obj): string | null {
  const v = o.idgroup ?? o.groupId ?? o.group_id ?? o.group ?? o.gid ?? o.folder ?? o.folderId;
  return v === undefined || v === null ? null : String(v);
}

function parseCove(data: Obj): ParsedImport | null {
  if (data.format !== "cove" || !Array.isArray(data.dials) || !Array.isArray(data.groups)) return null;
  const snap = data as unknown as Snapshot;
  const counter = { invalid: 0 };
  const groups: ImportedGroup[] = snap.groups.map((g, gi) => ({
    key: String(g.ref),
    name: g.name || `Group ${gi + 1}`,
    position: g.position ?? gi,
    color: g.color ?? null,
    dials: [],
  }));
  const byRef = new Map(groups.map((g) => [g.key, g]));
  const loose: ImportedGroup = { key: "__loose", name: "Imported", position: groups.length, color: null, dials: [] };
  snap.dials.forEach((d, i) => {
    const dial = dialFrom(d as unknown as Obj, i, counter);
    if (!dial) return;
    dial.title = d.title ?? dial.title;
    dial.createdAt = d.createdAt ? new Date(d.createdAt) : dial.createdAt;
    dial.ref = d.ref;
    dial.tags = Array.isArray(d.tags) ? d.tags.filter((t) => typeof t === "string") : [];
    dial.category = d.category ?? null;
    dial.contentType = d.contentType ?? null;
    dial.description = d.description ?? null;
    dial.pinned = !!d.pinned;
    dial.visits = Number(d.visitCount) || 0;
    dial.lastVisitedAt = d.lastVisitedAt ? new Date(d.lastVisitedAt) : null;
    dial.thumbnail = null; // Cove thumbnails are regenerated for this account
    (byRef.get(String(d.groupRef)) ?? loose).dials.push(dial);
  });
  if (loose.dials.length) groups.push(loose);
  return { format: "Cove", groups, invalidUrls: counter.invalid, cove: snap, settings: isObj(data.settings) ? data.settings : undefined };
}

function parseSpeedDial(data: Obj): ParsedImport | null {
  const counter = { invalid: 0 };
  const root = isObj(data.data) ? data.data : isObj(data.backup) ? data.backup : data;

  const groupSrc = root.groups ?? root.group ?? root.folders ?? root.categories;
  const dialSrc = root.dials ?? root.dial ?? root.bookmarks ?? root.links ?? root.sites ?? root.speeddials;
  const rawGroups = toCollection(groupSrc);
  const rawDials = toCollection(dialSrc);

  const groups = new Map<string, ImportedGroup>();
  rawGroups.forEach((g, gi) => {
    const key = String(g.id ?? g.idgroup ?? g.__key ?? gi);
    const name = str(g.title, g.name, g.label) ?? `Group ${gi + 1}`;
    groups.set(key, { key, name, position: num(g.position, g.idx, g.order) ?? gi, color: str(g.color), dials: [] });
    // Nested shape: groups carry their own dial arrays.
    const nested = toCollection(g.dials ?? g.items ?? g.bookmarks ?? g.links ?? g.children);
    nested.forEach((d, di) => {
      const dial = dialFrom(d, di, counter);
      if (dial) groups.get(key)!.dials.push(dial);
    });
  });

  const loose: ImportedGroup = { key: "__loose", name: "Imported", position: 9999, color: null, dials: [] };
  rawDials.forEach((d, i) => {
    if (!looksLikeDial(d)) return;
    const dial = dialFrom(d, i, counter);
    if (!dial) return;
    const gk = groupKeyOf(d);
    let target = gk !== null ? groups.get(gk) : undefined;
    if (!target && gk !== null) {
      // Group referenced by name rather than id.
      target = [...groups.values()].find((g) => g.name.toLowerCase() === gk.toLowerCase());
      if (!target && Number.isNaN(Number(gk))) {
        target = { key: gk, name: gk, position: groups.size, color: null, dials: [] };
        groups.set(gk, target);
      }
    }
    (target ?? loose).dials.push(dial);
  });

  // Last resort: flat array of dial-like objects anywhere at the top level.
  if (!rawGroups.length && !rawDials.length && Array.isArray(data)) {
    (data as unknown[]).forEach((d, i) => {
      const o = unwrap(d);
      if (isObj(o) && looksLikeDial(o)) {
        const dial = dialFrom(o, i, counter);
        if (dial) loose.dials.push(dial);
      }
    });
  }

  if (loose.dials.length) groups.set(loose.key, loose);
  const list = [...groups.values()].sort((a, b) => a.position - b.position);
  list.forEach((g) => g.dials.sort((a, b) => a.position - b.position));
  const total = list.reduce((n, g) => n + g.dials.length, 0);
  if (!total && !counter.invalid) return null;
  return {
    format: rawGroups.length || rawDials.length ? "Speed Dial 2" : "Generic bookmarks",
    groups: list.filter((g) => g.dials.length || g.key !== "__loose"),
    invalidUrls: counter.invalid,
  };
}

/** Walk unknown JSON looking for anything with url fields; used when no known shape matches. */
function parseGeneric(data: unknown): ParsedImport | null {
  const counter = { invalid: 0 };
  const groups = new Map<string, ImportedGroup>();
  const visit = (node: unknown, path: string[], depth: number) => {
    if (depth > 8) return;
    const n = unwrap(node);
    if (Array.isArray(n)) {
      n.forEach((x) => visit(x, path, depth + 1));
      return;
    }
    if (!isObj(n)) return;
    if (looksLikeDial(n)) {
      const name = path[path.length - 1] ?? "Imported";
      const g = groups.get(name) ?? { key: name, name, position: groups.size, color: null, dials: [] };
      const dial = dialFrom(n, g.dials.length, counter);
      if (dial) g.dials.push(dial);
      groups.set(name, g);
      return;
    }
    const label = str(n.title, n.name);
    for (const [k, v] of Object.entries(n)) visit(v, label ? [...path, label] : path.length ? path : [k], depth + 1);
  };
  visit(data, [], 0);
  const list = [...groups.values()].filter((g) => g.dials.length);
  if (!list.length) return null;
  return { format: "Generic bookmarks", groups: list, invalidUrls: counter.invalid };
}

export function parseImport(data: unknown): ParsedImport {
  const d = unwrap(data);
  if (isObj(d)) {
    const cove = parseCove(d);
    if (cove) return cove;
    const sd = parseSpeedDial(d);
    if (sd) return sd;
  }
  if (Array.isArray(d)) {
    const sd = parseSpeedDial({ dials: d });
    if (sd) return sd;
  }
  const generic = parseGeneric(d);
  if (generic) return generic;
  throw new Error("Cove couldn't find any links in this file. Make sure it's a Speed Dial 2 or Cove .json export.");
}

/** Decode a data: URI thumbnail from an export. */
export function decodeDataUri(uri: string): { buf: Buffer; contentType: string } | null {
  const m = uri.match(/^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/i);
  if (!m) return null;
  const buf = Buffer.from(m[2]!, "base64");
  if (buf.length < 500 || buf.length > 6_000_000) return null;
  return { buf, contentType: m[1]!.toLowerCase().replace("jpg", "jpeg") };
}
