import { Router, type IRouter } from "express";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, dialsTable, groupsTable, usersTable } from "@workspace/db";
import { readImage } from "../lib/thumbnails";
import { logger } from "../lib/logger";

// Routes reachable without signing in.
const router: IRouter = Router();

router.get("/share/:slug", async (req, res) => {
  const slug = String(req.params.slug ?? "");
  const [g] = await db
    .select()
    .from(groupsTable)
    .where(and(eq(groupsTable.shareSlug, slug), eq(groupsTable.shareEnabled, true), isNull(groupsTable.passwordHash)));
  if (!g) {
    res.status(404).json({ error: "This shared group doesn't exist or is no longer shared." });
    return;
  }
  const [owner] = await db.select({ name: usersTable.name }).from(usersTable).where(eq(usersTable.id, g.userId));
  const dials = await db
    .select()
    .from(dialsTable)
    .where(eq(dialsTable.groupId, g.id))
    .orderBy(asc(dialsTable.position), asc(dialsTable.id));
  res.setHeader("cache-control", "public, max-age=60");
  res.json({
    name: g.name,
    ownerName: owner?.name?.split(" ")[0] ?? null,
    icon: g.icon,
    dials: dials.map((d) => ({ title: d.title, url: d.url, domain: d.domain, thumbnailUrl: d.thumbnailUrl, faviconUrl: d.faviconUrl })),
  });
});

router.get("/thumbnails/:key", async (req, res) => {
  try {
    const img = await readImage(String(req.params.key ?? ""));
    if (!img) {
      res.status(404).end();
      return;
    }
    res.setHeader("content-type", img.contentType);
    res.setHeader("cache-control", "public, max-age=31536000, immutable");
    res.end(img.buf);
  } catch (err) {
    logger.warn({ err }, "Thumbnail read failed");
    res.status(502).end();
  }
});

export default router;
