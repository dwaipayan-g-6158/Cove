import { decodeRow, encodeRow, type Row } from "./codec";
import type { Store } from "./store";
import { T, type TableName } from "./tables";
import { compileWhere, UnsupportedZcqlError } from "./where";
import { id } from "./zcql";

// An in-process Store for CI and local runs (COVE_DATA=memory). Rows are kept the way Data Store returns them
// (encodeRow on write, decodeRow on read), so booleans, JSON columns and dates behave like the real thing.
// It has no schema: unknown columns and wrong types are not caught here. The live suite against Development
// is the check for real Catalyst behaviour.

/**
 * Columns Data Store enforces as unique, as far as the repo code declares them (null never conflicts).
 * The pk tables hold a composite key in "pk"; repo/library.ts and repo/search.ts count on a duplicate insert failing.
 */
const UNIQUE: Partial<Record<TableName, string[]>> = {
  [T.groups]: ["share_slug"], // routes/groups.ts retries on a duplicate slug
  [T.userSettings]: ["user_key"], // repo/settings.ts: "user_key is unique, so a racing insert just re-reads"
  [T.collectionItems]: ["pk"],
  [T.searchSelections]: ["pk"],
  [T.searchPins]: ["pk"],
  [T.savedSearches]: ["pk"],
  [T.blockedDomains]: ["pk"],
};

type Stored = Row & { ROWID: string };

// Catalyst ROWIDs are 17 digits, above 2^53: start the same way (odd, so Number(id) visibly rounds it), or an
// id-precision bug passes CI and breaks in production.
const FIRST_ROWID = BigInt("10000000000000001");

function duplicate(table: string, col: string): Error {
  return Object.assign(new Error("Duplicate value for " + col + " in " + table), { code: "DUPLICATE_VALUE" });
}

/** Only "ROWID" and "ROWID DESC" are used by the app; rows are kept in ROWID order, so DESC is a reversal. */
function isDescending(orderBy: string): boolean {
  const m = /^ROWID(\s+DESC)?$/i.exec(orderBy.trim());
  if (!m) throw new UnsupportedZcqlError("ORDER BY " + orderBy, "(order)");
  return !!m[1];
}

export class MemoryStore implements Store {
  private readonly tables = new Map<string, Map<string, Stored>>();
  private readonly objects = new Map<string, Buffer>();
  private next: bigint;

  constructor(firstRowId: bigint = FIRST_ROWID) {
    this.next = firstRowId;
  }

  private table(name: TableName): Map<string, Stored> {
    let t = this.tables.get(name);
    if (!t) this.tables.set(name, (t = new Map()));
    return t;
  }

  /** Matching rows in ascending ROWID order (Map insertion order, and ROWIDs only grow). */
  private match(table: TableName, where: string): Stored[] {
    const pred = compileWhere(where);
    return [...this.table(table).values()].filter((r) => pred(r));
  }

  private checkUnique(table: TableName, row: Row, selfRowId: string | null): void {
    for (const col of UNIQUE[table] ?? []) {
      const v = row[col];
      if (v === null || v === undefined) continue;
      for (const other of this.table(table).values()) {
        if (other.ROWID !== selfRowId && other[col] !== null && other[col] !== undefined && String(other[col]) === String(v)) {
          throw duplicate(table, col);
        }
      }
    }
  }

  private put(table: TableName, encoded: Row): Stored {
    this.checkUnique(table, encoded, null);
    const row: Stored = { ...encoded, ROWID: String(this.next++) };
    this.table(table).set(row.ROWID, row);
    return row;
  }

  async select<T extends Row>(table: TableName, where: string, orderBy = "ROWID"): Promise<T[]> {
    const desc = isDescending(orderBy);
    const rows = this.match(table, where);
    if (desc) rows.reverse();
    return rows.map((r) => decodeRow<T>(table, r));
  }

  async first<T extends Row>(table: TableName, where: string): Promise<T | null> {
    const r = this.match(table, where)[0];
    return r ? decodeRow<T>(table, r) : null;
  }

  async count(table: TableName, where: string): Promise<number> {
    return this.match(table, where).length;
  }

  async insert<T extends Row>(table: TableName, obj: Row): Promise<T> {
    return decodeRow<T>(table, this.put(table, encodeRow(table, obj)));
  }

  async insertMany(table: TableName, objs: Row[]): Promise<Row[]> {
    return objs.map((o) => decodeRow(table, this.put(table, encodeRow(table, o))));
  }

  async update<T extends Row>(table: TableName, rowId: string, patch: Row): Promise<T> {
    const cur = this.table(table).get(id(rowId));
    if (!cur) throw new Error("MemoryStore: no row " + rowId + " in " + table);
    const merged: Stored = { ...cur, ...encodeRow(table, patch), ROWID: cur.ROWID };
    this.checkUnique(table, merged, cur.ROWID);
    this.table(table).set(cur.ROWID, merged);
    return decodeRow<T>(table, merged);
  }

  async remove(table: TableName, where: string): Promise<void> {
    const t = this.table(table);
    for (const r of this.match(table, where)) t.delete(r.ROWID);
  }

  async putObject(key: string, body: Buffer | string, _contentType?: string): Promise<void> {
    this.objects.set(key, Buffer.from(body));
  }

  async getObject(key: string): Promise<Buffer | null> {
    const b = this.objects.get(key);
    return b ? Buffer.from(b) : null;
  }

  async deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

let shared: MemoryStore | undefined;

/** The process-wide store the server uses in COVE_DATA=memory mode, so every request sees the same data. */
export function sharedMemoryStore(): MemoryStore {
  return (shared ??= new MemoryStore());
}
