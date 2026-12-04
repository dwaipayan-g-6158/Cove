import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

// Local filesystem object storage. Files live under STORAGE_DIR
// (default: <repo>/.data/storage). Keys are always validated by callers.

export function storageRoot(): string {
  const configured = process.env.STORAGE_DIR;
  if (configured) return path.resolve(configured);
  return path.resolve(process.cwd(), "..", "..", ".data", "storage");
}

function resolveKey(key: string): string {
  const root = storageRoot();
  const full = path.resolve(root, key);
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  return full;
}

export async function saveObject(key: string, data: Buffer): Promise<void> {
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data);
}

export async function readObject(key: string): Promise<Buffer | null> {
  try {
    return await readFile(resolveKey(key));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function deleteObject(key: string): Promise<void> {
  await rm(resolveKey(key), { force: true });
}
