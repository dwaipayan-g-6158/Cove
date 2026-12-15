import { Router, type IRouter } from "express";
import { currentStore, dials as dialsRepo, groups as groupsRepo, users as usersRepo } from "@workspace/datastore";
import { readImage } from "../lib/thumbnails";
import { logger } from "../lib/logger";

// Routes reachable without signing in.
const router: IRouter = Router();

router.get("/share/:slug", async (req, res) => {
  const slug = String(req.params.slug ?? "");
  const st = currentStore();
  const g = /^[A-Za-z0-9_-]{1,100}$/.test(slug) ? await groupsRepo.bySlug(st, slug) : null;
  if (!g || !g.shareEnabled || g.passwordHash) {
    res.status(404).json({ error: "This shared group doesn't exist or is no longer shared." });
    return;
  }
  const owner = await usersRepo.byId(st, g.userId);
  const dials = (await dialsRepo.inGroups(st, g.userId, [g.id])).sort(
    (a, b) => a.position - b.position || (BigInt(a.id) < BigInt(b.id) ? -1 : 1),
  );
  // Revalidate every time (the ETag keeps it cheap) so turning sharing off takes effect at once.
  res.setHeader("cache-control", "no-cache");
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
