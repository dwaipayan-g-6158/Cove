import { Router, type IRouter } from "express";
import { timingSafeEqual } from "node:crypto";
import { T, runWithStore } from "@workspace/datastore";
import { adminStore } from "../lib/catalyst-admin";
import { queueHealthChecks, resumePendingEnrichment } from "../lib/enrich";
import { logger } from "../lib/logger";

// Called by Catalyst Job Scheduling crons (Webhook target), never by browsers. Guarded by a shared
// secret in the x-cove-cron-key header; disabled entirely when COVE_CRON_SECRET is not set.
const router: IRouter = Router();
const STALE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PER_SWEEP = 2_000;

export function cronKeyOk(given: unknown, expected = process.env["COVE_CRON_SECRET"]): boolean {
  if (!expected || typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Links never checked, or last checked more than a week ago, oldest first. */
export function staleDialIds(rows: Array<Record<string, unknown>>, now = Date.now(), limit = MAX_PER_SWEEP): string[] {
  return rows
    .map((r) => ({ id: String(r.id), at: r.health_checked_at ? new Date(String(r.health_checked_at)).getTime() : 0 }))
    .filter((r) => !r.at || now - r.at > STALE_MS)
    .sort((a, b) => a.at - b.at)
    .slice(0, limit)
    .map((r) => r.id);
}

router.post("/internal/health-sweep", async (req, res) => {
  if (!cronKeyOk(req.header("x-cove-cron-key"))) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const st = await adminStore();
  if (!st) {
    res.status(503).json({ error: "Self Client not configured." });
    return;
  }
  const result = await runWithStore(st, async () => {
    const ids = staleDialIds(await st.select(T.dials, "user_key IS NOT NULL"));
    queueHealthChecks(ids);
    const resumed = await resumePendingEnrichment();
    return { queued: ids.length, resumedEnrichment: resumed };
  });
  logger.info(result, "Scheduled health sweep");
  res.status(202).json(result);
});

export default router;
