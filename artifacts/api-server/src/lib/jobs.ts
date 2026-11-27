import { and, eq, inArray, sql } from "drizzle-orm";
import { db, jobsTable, type JobRow } from "@workspace/db";
import { logger } from "./logger";

export type JobKind = "import" | "health" | "enrich" | "thumbnails";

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
  const [job] = await db
    .insert(jobsTable)
    .values({
      userId,
      kind,
      total,
      status: total === 0 ? "done" : "queued",
      message: message ?? null,
      finishedAt: total === 0 ? new Date() : null,
    })
    .returning();
  return job!;
}

/** Record one finished unit of work; flips the job to done when everything is processed. */
export async function bumpJob(jobId: number, ok: boolean): Promise<void> {
  await db.execute(sql`
    UPDATE jobs SET
      processed = processed + 1,
      failed = failed + ${ok ? 0 : 1},
      status = CASE WHEN processed + 1 >= total THEN 'done' ELSE 'running' END,
      finished_at = CASE WHEN processed + 1 >= total THEN now() ELSE finished_at END
    WHERE id = ${jobId}
  `);
}

export async function setJobMessage(jobId: number, message: string): Promise<void> {
  await db.update(jobsTable).set({ message }).where(eq(jobsTable.id, jobId));
}

export function serializeJob(j: JobRow) {
  return {
    id: j.id,
    kind: j.kind as JobKind,
    status: j.status as "queued" | "running" | "done" | "failed",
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
  const res = await db
    .update(jobsTable)
    .set({ status: "failed", message: "Interrupted by a server restart. Run it again to finish.", finishedAt: new Date() })
    .where(and(inArray(jobsTable.status, ["queued", "running"])))
    .returning({ id: jobsTable.id });
  if (res.length) logger.info({ count: res.length }, "Closed interrupted jobs");
}
