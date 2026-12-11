// ZCQL has no prepared statements: every value goes through these helpers.

const PAGE = 300;

export function q(v: string | number | boolean | null | undefined): string {
  if (v == null) return "null";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("ZCQL: non-finite number");
    return String(v);
  }
  if (typeof v === "boolean") return v ? "'true'" : "'false'";
  return `'${v.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
}

/** A ROWID or bigint id: digits only, never quoted user input. */
export function id(v: string | number): string {
  const s = String(v);
  if (!/^\d{1,20}$/.test(s)) throw new Error("ZCQL: invalid id");
  return s;
}

export function inList(values: Array<string | number>, asId = false): string {
  if (values.length === 0) return "(null)";
  return `(${values.map((v) => (asId ? id(v) : q(v))).join(",")})`;
}

export type ZcqlRunner = (query: string) => Promise<Array<Record<string, Record<string, unknown>>>>;

/** Unwrap `[{ Table: {...} }]` into plain rows. */
export function unwrap(result: Array<Record<string, Record<string, unknown>>>, table: string) {
  return result.map((r) => r[table]).filter(Boolean);
}

/** Run a SELECT (without LIMIT) across all pages, 300 rows at a time. */
export async function selectAll(run: ZcqlRunner, table: string, query: string, max = 50_000) {
  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; offset < max; offset += PAGE) {
    const batch = unwrap(await run(`${query} LIMIT ${offset}, ${PAGE}`), table);
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return rows;
}
