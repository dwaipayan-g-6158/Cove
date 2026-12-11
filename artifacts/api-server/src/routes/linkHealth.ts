import { Router, type IRouter } from "express";
import { currentStore, T, q } from "@workspace/datastore";
import { StartHealthCheckBody } from "@workspace/api-zod";
import { notFound, rowIdParam, unlockTokenOf, validate } from "../lib/http";
import { createJob, getJob, listJobs, serializeJob, type JobRow } from "../lib/jobs";
import { queueHealthChecks } from "../lib/enrich";
import { logActivity, ownedDialIds, serializeDials } from "../lib/library";
import { uid } from "../middlewares/auth";
import { loadVisibleDials } from "./library";

const router: IRouter = Router();
const SEVERITY: Record<string, number> = { broken: 0, timeout: 1, redirected: 2, blocked: 3, unreadable: 4 };

async function activeHealthJob(userId: string): Promise<JobRow | undefined> {
  return (await listJobs(userId, 200)).find((j) => j.kind === "health" && (j.status === "queued" || j.status === "running"));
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
  const ids: string[] = body.dialIds?.length
    ? await ownedDialIds(userId, body.dialIds)
    : (await currentStore().select(T.dials, `user_key = ${q(userId)}`)).map((r) => String(r.id));
  const job = await createJob(userId, "health", ids.length, `Checking ${ids.length} link${ids.length === 1 ? "" : "s"}`);
  queueHealthChecks(ids, job.id);
  if (ids.length > 1) await logActivity(userId, "health", `Started a health check of ${ids.length} links`);
  res.status(202).json(serializeJob(job));
});

router.get("/jobs/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const job = await getJob(uid(req), id);
  if (!job) return notFound(res, "Job not found");
  res.json(serializeJob(job));
});

router.get("/jobs", async (req, res) => {
  res.json((await listJobs(uid(req), 20)).map(serializeJob));
});

export default router;
