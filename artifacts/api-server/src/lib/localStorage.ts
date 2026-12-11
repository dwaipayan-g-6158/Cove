import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { maybeStore } from "@workspace/datastore";

// Object storage. Inside a request on Catalyst, objects go to the Stratus bucket
// (AppSail disk is not persistent). Without a request Store (local dev, tests),
// files live under STORAGE_DIR (default: <repo>/.data/storage). Keys are validated by callers.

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

export async function saveObject(key: string, data: Buffer, contentType?: string): Promise<void> {
  const st = maybeStore();
  if (st) return st.putObject(key, data, contentType);
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data);
}

export async function readObject(key: string): Promise<Buffer | null> {
  const st = maybeStore();
  if (st) return st.getObject(key);
  try {
    return await readFile(resolveKey(key));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function deleteObject(key: string): Promise<void> {
  const st = maybeStore();
  if (st) return st.deleteObject(key);
  await rm(resolveKey(key), { force: true });
}
