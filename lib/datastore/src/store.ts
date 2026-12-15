import type { Row } from "./codec";
import type { TableName } from "./tables";

/**
 * What the repo layer needs from a data backend: Data Store rows (by ZCQL-style WHERE text) and Stratus
 * objects. CatalystStore talks to Catalyst; MemoryStore (CI and local tests) keeps everything in process.
 */
export interface Store {
  select<T extends Row>(table: TableName, where: string, orderBy?: string): Promise<T[]>;
  first<T extends Row>(table: TableName, where: string): Promise<T | null>;
  count(table: TableName, where: string): Promise<number>;
  insert<T extends Row>(table: TableName, obj: Row): Promise<T>;
  insertMany(table: TableName, objs: Row[]): Promise<Row[]>;
  update<T extends Row>(table: TableName, rowId: string, patch: Row): Promise<T>;
  remove(table: TableName, where: string): Promise<void>;
  putObject(key: string, body: Buffer | string, contentType?: string): Promise<void>;
  getObject(key: string): Promise<Buffer | null>;
  deleteObject(key: string): Promise<void>;
}
