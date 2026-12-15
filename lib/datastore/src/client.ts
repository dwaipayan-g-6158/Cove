import catalyst from "zcatalyst-sdk-node";
import type { IncomingMessage } from "node:http";
import { decodeRow, encodeRow, type Row } from "./codec";
import { id, q, selectAll, unwrap, type ZcqlRunner } from "./zcql";
import { STRATUS_BUCKET, type TableName } from "./tables";
import type { Store } from "./store";

// The server talks to Data Store with admin scope; per-user isolation is enforced
// in the repo layer by always filtering on `user_key`. App User table permissions
// stay OFF so browsers can never read Data Store directly.

type App = ReturnType<typeof catalyst.initialize>;

export function appFor(req: IncomingMessage): App {
  return catalyst.initialize(req as never, { scope: "admin" } as never);
}

export class CatalystStore implements Store {
  constructor(private readonly app: App) {}

  private run: ZcqlRunner = (query) =>
    (this.app.zcql().executeZCQLQuery(query) as Promise<Array<Record<string, Record<string, unknown>>>>);

  async select<T extends Row>(table: TableName, where: string, orderBy = "ROWID"): Promise<T[]> {
    const rows = await selectAll(this.run, table, `SELECT * FROM ${table} WHERE ${where} ORDER BY ${orderBy}`);
    return rows.map((r) => decodeRow<T>(table, r));
  }

  async first<T extends Row>(table: TableName, where: string): Promise<T | null> {
    const res = unwrap(await this.run(`SELECT * FROM ${table} WHERE ${where} LIMIT 0, 1`), table);
    return res[0] ? decodeRow<T>(table, res[0]) : null;
  }

  async count(table: TableName, where: string): Promise<number> {
    const res = unwrap(await this.run(`SELECT COUNT(ROWID) FROM ${table} WHERE ${where}`), table);
    const v = res[0] ? Object.values(res[0])[0] : 0;
    return Number(v ?? 0);
  }

  async insert<T extends Row>(table: TableName, obj: Row): Promise<T> {
    const row = await this.app.datastore().table(table).insertRow(encodeRow(table, obj) as never);
    return decodeRow<T>(table, row as Row);
  }

  async insertMany(table: TableName, objs: Row[]): Promise<Row[]> {
    const out: Row[] = [];
    for (let i = 0; i < objs.length; i += 200) {
      const chunk = objs.slice(i, i + 200).map((o) => encodeRow(table, o));
      const rows = (await this.app.datastore().table(table).insertRows(chunk as never)) as Row[];
      out.push(...rows.map((r) => decodeRow(table, r)));
    }
    return out;
  }

  async update<T extends Row>(table: TableName, rowId: string, patch: Row): Promise<T> {
    const row = await this.app
      .datastore()
      .table(table)
      .updateRow({ ...encodeRow(table, patch), ROWID: id(rowId) } as never);
    return decodeRow<T>(table, row as Row);
  }

  async remove(table: TableName, where: string): Promise<void> {
    await this.run(`DELETE FROM ${table} WHERE ${where}`);
  }

  // ---- Stratus objects (bucket STRATUS_BUCKET)
  private bucket() {
    return (this.app as unknown as { stratus(): { bucket(n: string): StratusBucket } }).stratus().bucket(STRATUS_BUCKET);
  }

  async putObject(key: string, body: Buffer | string, contentType = "application/octet-stream"): Promise<void> {
    await this.bucket().putObject(key, body, { contentType, overwrite: true });
  }

  async getObject(key: string): Promise<Buffer | null> {
    try {
      const stream = await this.bucket().getObject(key);
      const chunks: Buffer[] = [];
      for await (const c of stream) chunks.push(Buffer.from(c as Uint8Array));
      return Buffer.concat(chunks);
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      if (/not.?found|no.?such|404/i.test(msg)) return null;
      throw err;
    }
  }

  async deleteObject(key: string): Promise<void> {
    try {
      await this.bucket().deleteObject(key);
    } catch (err) {
      if (!/not.?found|no.?such|404/i.test(String((err as Error)?.message ?? err))) throw err;
    }
  }
}

type StratusBucket = {
  putObject(key: string, body: Buffer | string, opts?: Record<string, unknown>): Promise<unknown>;
  getObject(key: string): Promise<AsyncIterable<unknown>>;
  deleteObject(key: string): Promise<unknown>;
};

export { q, id };
