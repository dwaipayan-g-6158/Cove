import { Router, type IRouter } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, dialsTable, jobsTable } from "@workspace/db";
import { StartHealthCheckBody } from "@workspace/api-zod";
import { idParam, notFound, unlockTokenOf, validate } from "../lib/http";
import { createJob, serializeJob } from "../lib/jobs";
import { queueHealthChecks } from "../lib/enrich";
import { logActivity, ownedDialIds, serializeDials } from "../lib/library";
import { uid } from "../middlewares/auth";
import { loadVisibleDials } from "./library";

const router: IRouter = Router();
const SEVERITY: Record<string, number> = { broken: 0, timeout: 1, redirected: 2, blocked: 3, unreadable: 4 };

async function activeHealthJob(userId: string) {
  const [job] = await db
    .select()
    .from(jobsTable)
    .where(and(eq(jobsTable.userId, userId), eq(jobsTable.kind, "health"), inArray(jobsTable.status, ["queued", "running"])))
    .orderBy(desc(jobsTable.createdAt))
    .limit(1);
  return job;
}

router.get("/link-health", async (req, res) => {
  const userId = uid(req);
  const { dials } = await loadVisibleDials(userId, unlockTokenOf(req));
  const counts = { ok: 0, redirected: 0, broken: 0, blocked: 0, unreadable: 0, timeout: 0, unchecked: 0 };
  let lastChecked: Date | null = null;
  for (const d of dials) {
    counts[d.healthStatus as keyof typeof counts] = (counts[d.healthStatus as keyof typeof counts] ?? 0) + 1;
    if (d.healthCheckedAt && (!lastChecked || d.healthCheckedAt > lastChecked)) lastChecked = d.healthCheckedAt;
  }
  const checked = dials.length - counts.unchecked;
  const healthy = counts.ok + counts.blocked + counts.unreadable + counts.redirected * 0.5;
  const issues = dials
    .filter((d) => d.healthStatus in SEVERITY)
    .sort((a, b) => SEVERITY[a.healthStatus]! - SEVERITY[b.healthStatus]! || a.title.localeCompare(b.title))
    .slice(0, 300);
  const job = await activeHealthJob(userId);
  res.json({
    total: dials.length,
    checked,
    score: checked ? Math.round((100 * healthy) / checked) : 100,
    counts,
    lastRunAt: lastChecked,
    activeJob: job ? serializeJob(job) : null,
    issues: await serializeDials(issues),
  });
});

router.post("/link-health/check", async (req, res) => {
  const body = validate(StartHealthCheckBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const running = await activeHealthJob(userId);
  if (running) {
    res.status(202).json(serializeJob(running));
    return;
  }
  const ids = body.dialIds?.length
    ? await ownedDialIds(userId, body.dialIds)
    : (await db.select({ id: dialsTable.id }).from(dialsTable).where(eq(dialsTable.userId, userId))).map((r) => r.id);
  const job = await createJob(userId, "health", ids.length, `Checking ${ids.length} link${ids.length === 1 ? "" : "s"}`);
  queueHealthChecks(ids, job.id);
  if (ids.length > 1) await logActivity(userId, "health", `Started a health check of ${ids.length} links`);
  res.status(202).json(serializeJob(job));
});

router.get("/jobs/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const [job] = await db
    .select()
    .from(jobsTable)
    .where(and(eq(jobsTable.id, id), eq(jobsTable.userId, uid(req))));
  if (!job) return notFound(res, "Job not found");
  res.json(serializeJob(job));
});

router.get("/jobs", async (req, res) => {
  const rows = await db.select().from(jobsTable).where(eq(jobsTable.userId, uid(req))).orderBy(desc(jobsTable.createdAt)).limit(20);
  res.json(rows.map(serializeJob));
});

export default router;
