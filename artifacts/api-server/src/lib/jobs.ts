import { currentStore, T, q, id as zid } from "@workspace/datastore";
import { logger } from "./logger";

export type JobKind = "import" | "health" | "enrich" | "thumbnails";
export type JobStatus = "queued" | "running" | "done" | "failed";

export type JobRow = {
  id: string;
  userId: string;
  kind: string;
  status: JobStatus;
  total: number;
  processed: number;
  failed: number;
  message: string | null;
  createdAt: Date;
  finishedAt: Date | null;
};

type Raw = Record<string, unknown>;

function toJob(r: Raw): JobRow {
  return {
    id: String(r.id),
    userId: String(r.user_key),
    kind: String(r.kind),
    status: (r.status as JobStatus) ?? "queued",
    total: Number(r.total ?? 0),
    processed: Number(r.processed ?? 0),
    failed: Number(r.failed ?? 0),
    message: r.message == null || r.message === "" ? null : String(r.message),
    createdAt: r.created_at ? new Date(String(r.created_at)) : new Date(0),
    finishedAt: r.finished_at ? new Date(String(r.finished_at)) : null,
  };
}

/** Small in-process task runner with a concurrency cap. */
export function createRunner(concurrency: number) {
  let active = 0;
  const queue: Array<() => Promise<void>> = [];
  const next = () => {
    while (active < concurrency && queue.length) {
      const task = queue.shift()!;
      active++;
      task()
        .catch((err) => logger.error({ err }, "Background task failed"))
        .finally(() => {
          active--;
          next();
        });
    }
  };
  return {
    push(task: () => Promise<void>) {
      queue.push(task);
      next();
    },
    get size() {
      return queue.length + active;
    },
  };
}

export async function createJob(userId: string, kind: JobKind, total: number, message?: string): Promise<JobRow> {
  const r = await currentStore().insert(T.jobs, {
    user_key: userId,
    kind,
    total,
    processed: 0,
    failed: 0,
    status: total === 0 ? "done" : "queued",
    message: message ?? null,
    created_at: new Date(),
    finished_at: total === 0 ? new Date() : null,
  });
  return toJob(r);
}

export async function getJob(userId: string, jobId: string): Promise<JobRow | null> {
  const r = await currentStore().first(T.jobs, `ROWID = ${zid(jobId)} AND user_key = ${q(userId)}`);
  return r ? toJob(r) : null;
}

export async function listJobs(userId: string, limit = 20): Promise<JobRow[]> {
  const rows = (await currentStore().select(T.jobs, `user_key = ${q(userId)}`)).map(toJob);
  return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit);
}

export async function runningJob(userId: string, kind: JobKind, message: string): Promise<JobRow | null> {
  const rows = await currentStore().select(T.jobs, `user_key = ${q(userId)} AND kind = ${q(kind)} AND status IN ('queued', 'running')`);
  return rows.map(toJob).find((j) => j.message === message) ?? null;
}

// Data Store has no atomic increment, so bumps for the same job are serialised in-process.
const bumpChains = new Map<string, Promise<void>>();

/** Record one finished unit of work; flips the job to done when everything is processed. */
export function bumpJob(jobId: string, ok: boolean): Promise<void> {
  const prev = bumpChains.get(jobId) ?? Promise.resolve();
  const next = prev.then(async () => {
    const st = currentStore();
    const r = await st.first(T.jobs, `ROWID = ${zid(jobId)}`);
    if (!r) return;
    const j = toJob(r);
    const processed = j.processed + 1;
    const done = processed >= j.total;
    await st.update(T.jobs, jobId, {
      processed,
      failed: j.failed + (ok ? 0 : 1),
      status: done ? "done" : "running",
      ...(done ? { finished_at: new Date() } : {}),
    });
  });
  const tracked = next.catch((err) => logger.error({ err, jobId }, "Job progress update failed"));
  bumpChains.set(jobId, tracked);
  void tracked.finally(() => {
    if (bumpChains.get(jobId) === tracked) bumpChains.delete(jobId);
  });
  return tracked;
}

export async function setJobMessage(jobId: string, message: string): Promise<void> {
  await currentStore().update(T.jobs, jobId, { message: message.slice(0, 9000) });
}

export function serializeJob(j: JobRow) {
  return {
    id: j.id,
    kind: j.kind as JobKind,
    status: j.status,
    total: j.total,
    processed: j.processed,
    failed: j.failed,
    message: j.message,
    createdAt: j.createdAt,
    finishedAt: j.finishedAt,
  };
}

/** Jobs that were mid-flight when the server stopped can never finish; close them honestly. */
export async function closeInterruptedJobs(): Promise<void> {
  const st = currentStore();
  const rows = await st.select(T.jobs, `status IN ('queued', 'running')`);
  for (const r of rows)
    await st.update(T.jobs, String(r.id), {
      status: "failed",
      message: "Interrupted by a server restart. Run it again to finish.",
      finished_at: new Date(),
    });
  if (rows.length) logger.info({ count: rows.length }, "Closed interrupted jobs");
}
