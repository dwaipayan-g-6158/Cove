import { BOOL_COLUMNS, JSON_COLUMNS, type TableName } from "./tables";

export type Row = Record<string, unknown>;

const SYSTEM = new Set(["CREATORID", "CREATEDTIME", "MODIFIEDTIME"]);

export function toBool(v: unknown): boolean {
  return v === true || v === "true";
}

/** Data Store stores 4-byte UTF-8 (emoji) as "?": strip it before writing. */
export function stripEmoji(s: string): string {
  return s.replace(/[\u{10000}-\u{10FFFF}]/gu, "");
}

export function nowIso(): string {
  return new Date().toISOString();
}

// Data Store `datetime` columns reject ISO-8601 ("datetime value expected") and
// accept only "YYYY-MM-DD HH:mm:ss". We always write UTC and read back as ISO Z.
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;
const DS_DT_RE = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?::\d{1,3})?$/;

export function toDsDatetime(d: Date): string {
  return d.toISOString().slice(0, 19).replace("T", " ");
}

export function fromDsDatetime(v: string): string | null {
  const m = DS_DT_RE.exec(v);
  return m ? `${m[1]}T${m[2]}.000Z` : null;
}

export function parseJson<T>(v: unknown, fallback: T): T {
  if (v == null || v === "") return fallback;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

/** Decode a raw Data Store row: booleans, JSON text, ROWID as string id. */
export function decodeRow<T extends Row = Row>(table: TableName, raw: Row): T {
  const out: Row = {};
  const bools = BOOL_COLUMNS[table] ?? [];
  const jsons = JSON_COLUMNS[table] ?? [];
  for (const [k, v] of Object.entries(raw)) {
    if (SYSTEM.has(k)) continue;
    if (bools.includes(k)) out[k] = toBool(v);
    else if (jsons.includes(k)) out[k] = parseJson(v, null);
    else if (typeof v === "string" && k !== "ROWID") out[k] = v === "" ? null : (fromDsDatetime(v) ?? v);
    else out[k] = v === "" ? null : v;
  }
  if (raw.ROWID != null) out.id = String(raw.ROWID);
  return out as T;
}

/** Encode a JS object for insert/update. Undefined keys are dropped. */
export function encodeRow(table: TableName, obj: Row): Row {
  const out: Row = {};
  const bools = BOOL_COLUMNS[table] ?? [];
  const jsons = JSON_COLUMNS[table] ?? [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || k === "id") continue;
    if (bools.includes(k)) out[k] = toBool(v) ? "true" : "false";
    else if (jsons.includes(k)) out[k] = v == null ? null : JSON.stringify(v);
    else if (v instanceof Date) out[k] = toDsDatetime(v);
    else if (typeof v === "string" && ISO_RE.test(v)) out[k] = toDsDatetime(new Date(v));
    else if (typeof v === "string") out[k] = stripEmoji(v);
    else out[k] = v;
  }
  return out;
}
