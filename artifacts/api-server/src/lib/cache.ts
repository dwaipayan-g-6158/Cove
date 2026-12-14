// Catalyst Cache (segment from APP_CACHE_SEGMENT_ID) shared by every AppSail instance, so counters
// survive restarts and scale-out. Falls back to an in-process map when the segment or the Self
// Client credentials are absent (local dev) or when Cache is briefly unreachable.
import { adminApp } from "./catalyst-admin";
import { logger } from "./logger";

type Segment = {
  getValue(key: string): Promise<string | null>;
  put(key: string, value: string, expiryHours?: number): Promise<unknown>;
  update(key: string, value: string, expiryHours?: number): Promise<unknown>;
};

const local = new Map<string, { value: string; expiresAt: number }>();
let warned = false;

async function segment(): Promise<Segment | null> {
  const id = process.env["APP_CACHE_SEGMENT_ID"]?.trim();
  if (!id) return null;
  try {
    const app = (await adminApp()) as unknown as { cache(): { segment(id: string): Segment } } | null;
    return app ? app.cache().segment(id) : null;
  } catch (err) {
    if (!warned) logger.warn({ err: (err as Error).message }, "Catalyst Cache unavailable; using in-process cache");
    warned = true;
    return null;
  }
}

function localGet(key: string): string | null {
  const hit = local.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    local.delete(key);
    return null;
  }
  return hit.value;
}

function localSet(key: string, value: string, hours: number) {
  local.set(key, { value, expiresAt: Date.now() + hours * 3_600_000 });
  if (local.size > 20_000) for (const [k, v] of local) if (v.expiresAt <= Date.now()) local.delete(k);
}

export async function cacheGet(key: string): Promise<string | null> {
  const seg = await segment();
  if (seg) {
    try {
      // Deleted keys come back as null, not as an error.
      return (await seg.getValue(key)) || null;
    } catch {
      /* fall through to local */
    }
  }
  return localGet(key);
}

/** TTL is in hours (Catalyst max 48). update() must always carry it or the TTL resets to 48h. */
export async function cacheSet(key: string, value: string, hours: number): Promise<void> {
  const ttl = Math.max(1, Math.min(48, Math.ceil(hours)));
  localSet(key, value, ttl);
  const seg = await segment();
  if (!seg) return;
  try {
    await seg.put(key, value, ttl);
  } catch {
    try {
      await seg.update(key, value, ttl);
    } catch (err) {
      logger.warn({ err: (err as Error).message, key }, "Catalyst Cache write failed");
    }
  }
}

/** Test hook. */
export function _resetLocalCache() {
  local.clear();
}
