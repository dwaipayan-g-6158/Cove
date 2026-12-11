import { Router, type IRouter } from "express";
import { collections as collectionsRepo, currentStore, dials as dialsRepo, groups as groupsRepo } from "@workspace/datastore";
import { CreateRestorePointBody } from "@workspace/api-zod";
import { notFound, rowIdParam, validate } from "../lib/http";
import {
  applySnapshot,
  buildSnapshot,
  createRestorePoint,
  currentCounts,
  deleteRestorePoint,
  diffAgainstCurrent,
  listRestorePoints,
  loadSnapshot,
  ownedRestorePoint,
  serializeRestorePoint,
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
  res.json((await listRestorePoints(uid(req))).map(serializeRestorePoint));
});

router.post("/restore-points", async (req, res) => {
  const body = validate(CreateRestorePointBody, req.body, res);
  if (!body) return;
  const rp = await createRestorePoint(uid(req), body.name.trim(), "manual", body.note?.trim() || null);
  res.status(201).json(serializeRestorePoint(rp));
});

router.get("/restore-points/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const rp = await ownedRestorePoint(uid(req), id);
  if (!rp) return notFound(res, "Restore point not found");
  const snap = await loadSnapshot(rp);
  if (!snap) return notFound(res, "Restore point data is missing");
  const diff = await diffAgainstCurrent(uid(req), snap);
  res.json({
    restorePoint: serializeRestorePoint(rp),
    current: await currentCounts(uid(req)),
    groupNames: snap.groups.map((g) => g.name),
    ...diff,
  });
});

router.delete("/restore-points/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const rp = await ownedRestorePoint(uid(req), id);
  if (!rp) return notFound(res, "Restore point not found");
  await deleteRestorePoint(rp);
  res.status(204).end();
});

router.post("/restore-points/:id/restore", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const userId = uid(req);
  const rp = await ownedRestorePoint(userId, id);
  if (!rp) return notFound(res, "Restore point not found");
  const snap = await loadSnapshot(rp);
  if (!snap) return notFound(res, "Restore point data is missing");
  const safety = await createRestorePoint(userId, `Before restoring “${rp.name}”`, "pre_restore");
  const pending = await applySnapshot(userId, snap);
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
  const rows = await dialsRepo.listForUser(currentStore(), userId);
  return new Set(rows.map((r) => r.normalizedUrl));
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
  const st = currentStore();
  const safety = await createRestorePoint(userId, `Before importing from ${parsed.format}`, "pre_import");

  const existing = await existingUrls(userId);
  const ws = await activeWorkspaceId(userId);
  const groups = await groupsRepo.inWorkspace(st, userId, ws);
  const byName = new Map(groups.map((g) => [g.name.toLowerCase(), g]));
  let nextGroupPos = groups.reduce((m, g) => Math.max(m, g.position), -1) + 1;
  let groupsCreated = 0;
  let duplicatesSkipped = 0;
  const createdIds: string[] = [];
  const refToId = new Map<string, string>(); // export ref -> new dial id (for Cove collections)

  for (const g of parsed.groups) {
    if (!g.dials.length) continue;
    let target = byName.get(g.name.toLowerCase());
    if (!target) {
      target = await groupsRepo.create(st, userId, { workspaceId: ws, name: g.name, color: g.color, position: nextGroupPos++ });
      byName.set(g.name.toLowerCase(), target);
      groupsCreated++;
    }
    let pos = (await dialsRepo.maxPosition(st, userId, target.id)) + 1;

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
      const row = await dialsRepo.create(st, userId, {
        groupId: target.id,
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
        visitCount: d.visits ?? 0,
        lastVisitedAt: d.lastVisitedAt ?? null,
        enrichmentStatus: "pending",
        ...(d.createdAt ? { createdAt: d.createdAt } : {}),
      });
      createdIds.push(row.id);
      refToId.set(d.ref !== undefined ? `cove:${d.ref}` : `${g.key}/${i}`, row.id);
    }
  }

  // Cove exports also carry collections.
  if (parsed.cove?.collections?.length) {
    for (const c of parsed.cove.collections) {
      const ids = c.dialRefs.map((ref) => refToId.get(`cove:${ref}`)).filter((x): x is string => !!x);
      if (!ids.length) continue;
      const col = await collectionsRepo.create(st, userId, { name: c.name, description: c.description, color: c.color, icon: c.icon });
      await collectionsRepo.addItems(st, userId, col.id, ids);
    }
  }

  const job = await createJob(
    userId,
    "import",
    createdIds.length,
    createdIds.length ? `Checking links and building tags and pictures for ${createdIds.length} imported links` : "Nothing new to import",
  );
  const needsTags = parsed.format !== "Cove";
  queueEnrichment(needsTags ? createdIds : [], { metadata: true, thumbnail: true, tags: true, health: checkLinks }, job.id);
  queueEnrichment(needsTags ? [] : createdIds, { metadata: false, thumbnail: true, tags: false, health: checkLinks }, job.id);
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
