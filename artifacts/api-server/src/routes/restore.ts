import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import { collectionItemsTable, collectionsTable, db, dialsTable, groupsTable, restorePointsTable } from "@workspace/db";
import { CreateRestorePointBody } from "@workspace/api-zod";
import { idParam, notFound, validate } from "../lib/http";
import {
  applySnapshot,
  buildSnapshot,
  createRestorePoint,
  currentCounts,
  diffAgainstCurrent,
  serializeRestorePoint,
  type Snapshot,
} from "../lib/snapshot";
import { decodeDataUri, parseImport, type ParsedImport } from "../lib/importers";
import { storeImage, thumbnailPublicUrl } from "../lib/thumbnails";
import { createJob, serializeJob } from "../lib/jobs";
import { faviconFallback, queueEnrichment } from "../lib/enrich";
import { logActivity } from "../lib/library";
import { canonicalUrl, domainOf, titleFromUrl } from "../lib/urls";
import { logger } from "../lib/logger";
import { activeWorkspaceId } from "../lib/workspaces";
import { uid } from "../middlewares/auth";

const router: IRouter = Router();

// ---------------------------------------------------------------- restore points

router.get("/restore-points", async (req, res) => {
  const rows = await db
    .select({
      id: restorePointsTable.id,
      userId: restorePointsTable.userId,
      name: restorePointsTable.name,
      note: restorePointsTable.note,
      kind: restorePointsTable.kind,
      counts: restorePointsTable.counts,
      sizeBytes: restorePointsTable.sizeBytes,
      createdAt: restorePointsTable.createdAt,
    })
    .from(restorePointsTable)
    .where(eq(restorePointsTable.userId, uid(req)))
    .orderBy(desc(restorePointsTable.createdAt));
  res.json(rows.map((r) => serializeRestorePoint({ ...r, snapshot: {} })));
});

router.post("/restore-points", async (req, res) => {
  const body = validate(CreateRestorePointBody, req.body, res);
  if (!body) return;
  const rp = await createRestorePoint(uid(req), body.name.trim(), "manual", body.note?.trim() || null);
  res.status(201).json(serializeRestorePoint(rp));
});

async function ownedPoint(userId: string, id: number) {
  const [rp] = await db
    .select()
    .from(restorePointsTable)
    .where(and(eq(restorePointsTable.id, id), eq(restorePointsTable.userId, userId)));
  return rp;
}

router.get("/restore-points/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const rp = await ownedPoint(uid(req), id);
  if (!rp) return notFound(res, "Restore point not found");
  const snap = rp.snapshot as unknown as Snapshot;
  const diff = await diffAgainstCurrent(uid(req), snap);
  res.json({
    restorePoint: serializeRestorePoint(rp),
    current: await currentCounts(uid(req)),
    groupNames: snap.groups.map((g) => g.name),
    ...diff,
  });
});

router.delete("/restore-points/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const deleted = await db
    .delete(restorePointsTable)
    .where(and(eq(restorePointsTable.id, id), eq(restorePointsTable.userId, uid(req))))
    .returning({ id: restorePointsTable.id });
  if (!deleted.length) return notFound(res, "Restore point not found");
  res.status(204).end();
});

router.post("/restore-points/:id/restore", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const userId = uid(req);
  const rp = await ownedPoint(userId, id);
  if (!rp) return notFound(res, "Restore point not found");
  const safety = await createRestorePoint(userId, `Before restoring “${rp.name}”`, "pre_restore");
  const pending = await applySnapshot(userId, rp.snapshot as unknown as Snapshot);
  queueEnrichment(pending);
  await logActivity(userId, "restored", `Restored “${rp.name}”`);
  res.json({ restored: true, safetyPointId: safety.id, counts: await currentCounts(userId) });
});

// ---------------------------------------------------------------- import

function importData(body: unknown): unknown {
  const b = body as { data?: unknown; html?: unknown } | null;
  if (typeof b?.html === "string" && b.html.trim()) return b.html;
  const data = b?.data;
  return data && typeof data === "object" ? data : null;
}

async function existingUrls(userId: string): Promise<Set<string>> {
  const rows = await db.select({ n: dialsTable.normalizedUrl }).from(dialsTable).where(eq(dialsTable.userId, userId));
  return new Set(rows.map((r) => r.n));
}

function tryParse(data: unknown): { parsed: ParsedImport } | { error: string } {
  try {
    return { parsed: parseImport(data) };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

router.post("/import/preview", async (req, res) => {
  const data = importData(req.body);
  if (!data) {
    res.status(400).json({ error: "Upload a .json export or a browser bookmarks .html file." });
    return;
  }
  const r = tryParse(data);
  if ("error" in r) {
    res.status(400).json({ error: r.error });
    return;
  }
  const { parsed } = r;
  const existing = await existingUrls(uid(req));
  const seen = new Set<string>();
  let duplicates = 0;
  for (const g of parsed.groups)
    for (const d of g.dials) {
      const n = canonicalUrl(d.url);
      if (existing.has(n) || seen.has(n)) duplicates++;
      seen.add(n);
    }
  const sample = parsed.groups.flatMap((g) => g.dials.slice(0, 3).map((d) => ({ url: d.url, title: d.title ?? titleFromUrl(d.url), group: g.name }))).slice(0, 10);
  res.json({
    format: parsed.format,
    groups: parsed.groups.map((g) => ({ name: g.name, count: g.dials.length })),
    totalDials: parsed.groups.reduce((n, g) => n + g.dials.length, 0),
    duplicates,
    invalidUrls: parsed.invalidUrls,
    sample,
  });
});

router.post("/import", async (req, res) => {
  const data = importData(req.body);
  if (!data) {
    res.status(400).json({ error: "Upload a .json export or a browser bookmarks .html file." });
    return;
  }
  const checkLinks = (req.body as { checkLinks?: boolean }).checkLinks !== false;
  const skipDuplicates = (req.body as { skipDuplicates?: boolean }).skipDuplicates !== false;
  const r = tryParse(data);
  if ("error" in r) {
    res.status(400).json({ error: r.error });
    return;
  }
  const { parsed } = r;
  const userId = uid(req);
  const safety = await createRestorePoint(userId, `Before importing from ${parsed.format}`, "pre_import");

  const existing = await existingUrls(userId);
  const ws = await activeWorkspaceId(userId);
  const groups = await db
    .select()
    .from(groupsTable)
    .where(and(eq(groupsTable.userId, userId), eq(groupsTable.workspaceId, ws)));
  const byName = new Map(groups.map((g) => [g.name.toLowerCase(), g]));
  let nextGroupPos = groups.reduce((m, g) => Math.max(m, g.position), -1) + 1;
  let groupsCreated = 0;
  let duplicatesSkipped = 0;
  const createdIds: number[] = [];
  const refToId = new Map<string, number>(); // export ref -> new dial id (for Cove collections)

  for (const g of parsed.groups) {
    if (!g.dials.length) continue;
    let target = byName.get(g.name.toLowerCase());
    if (!target) {
      [target] = await db
        .insert(groupsTable)
        .values({ userId, workspaceId: ws, name: g.name, color: g.color, position: nextGroupPos++ })
        .returning();
      byName.set(g.name.toLowerCase(), target!);
      groupsCreated++;
    }
    const [{ max } = { max: -1 }] = await db
      .select({ max: dialsTable.position })
      .from(dialsTable)
      .where(eq(dialsTable.groupId, target!.id))
      .orderBy(desc(dialsTable.position))
      .limit(1);
    let pos = Number(max ?? -1) + 1;

    const rows: Array<typeof dialsTable.$inferInsert & { __ref: string }> = [];
    for (const [i, d] of g.dials.entries()) {
      const norm = canonicalUrl(d.url);
      if (skipDuplicates && existing.has(norm)) {
        duplicatesSkipped++;
        continue;
      }
      existing.add(norm);
      let thumbnailUrl: string | null = null;
      if (d.thumbnail?.startsWith("data:")) {
        const img = decodeDataUri(d.thumbnail);
        if (img) {
          try {
            thumbnailUrl = thumbnailPublicUrl(await storeImage(img.buf, img.contentType));
          } catch (err) {
            logger.warn({ err }, "Could not store imported thumbnail");
          }
        }
      }
      rows.push({
        __ref: d.ref !== undefined ? `cove:${d.ref}` : `${g.key}/${i}`,
        userId,
        groupId: target!.id,
        url: d.url,
        normalizedUrl: norm,
        title: d.title || titleFromUrl(d.url),
        titleLocked: !!d.title,
        description: d.description ?? null,
        domain: domainOf(d.url),
        faviconUrl: faviconFallback(domainOf(d.url)),
        thumbnailUrl,
        thumbnailSource: thumbnailUrl ? "screenshot" : "none",
        tags: d.tags ?? [],
        category: d.category ?? null,
        contentType: d.contentType ?? null,
        pinned: d.pinned ?? false,
        position: pos++,
        visitCount: d.visits,
        lastVisitedAt: d.lastVisitedAt ?? null,
        enrichmentStatus: "pending",
        ...(d.createdAt ? { createdAt: d.createdAt } : {}),
      });
    }
    for (let i = 0; i < rows.length; i += 300) {
      const chunk = rows.slice(i, i + 300);
      const inserted = await db
        .insert(dialsTable)
        .values(chunk.map(({ __ref: _ref, ...v }) => v))
        .returning({ id: dialsTable.id });
      inserted.forEach((row, idx) => {
        createdIds.push(row.id);
        refToId.set(chunk[idx]!.__ref, row.id);
      });
    }
  }

  // Cove exports also carry collections.
  if (parsed.cove?.collections?.length) {
    const snap = parsed.cove;
    for (const c of snap.collections) {
      const ids = c.dialRefs.map((ref) => refToId.get(`cove:${ref}`)).filter((x): x is number => !!x);
      if (!ids.length) continue;
      const [col] = await db
        .insert(collectionsTable)
        .values({ userId, name: c.name, description: c.description, color: c.color, icon: c.icon })
        .returning({ id: collectionsTable.id });
      await db.insert(collectionItemsTable).values(ids.map((dialId) => ({ collectionId: col!.id, dialId })));
    }
  }

  const job = await createJob(
    userId,
    "import",
    createdIds.length,
    createdIds.length ? `Checking links and building tags and pictures for ${createdIds.length} imported links` : "Nothing new to import",
  );
  const needsTags = new Set<number>();
  if (parsed.format !== "Cove") createdIds.forEach((id) => needsTags.add(id));
  queueEnrichment(
    createdIds.filter((id) => needsTags.has(id)),
    { metadata: true, thumbnail: true, tags: true, health: checkLinks },
    job.id,
  );
  queueEnrichment(
    createdIds.filter((id) => !needsTags.has(id)),
    { metadata: false, thumbnail: true, tags: false, health: checkLinks },
    job.id,
  );
  await logActivity(
    userId,
    "imported",
    `Imported ${createdIds.length} link${createdIds.length === 1 ? "" : "s"} from ${parsed.format}${duplicatesSkipped ? ` (${duplicatesSkipped} duplicates skipped)` : ""}`,
  );
  res.status(202).json({
    job: serializeJob(job),
    groupsCreated,
    dialsCreated: createdIds.length,
    duplicatesSkipped,
    restorePointId: safety.id,
  });
});

router.get("/export", async (req, res) => {
  const snap = await buildSnapshot(uid(req), { forExport: true });
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader("content-disposition", `attachment; filename="cove-export-${date}.json"`);
  res.json(snap);
});

export default router;
