import { Router, type IRouter } from "express";
import { collections as collectionsRepo, currentStore, dials as dialsRepo } from "@workspace/datastore";
import { AddCollectionItemsBody, CreateCollectionBody, RemoveCollectionItemsBody, UpdateCollectionBody } from "@workspace/api-zod";
import { notFound, rowIdParam, unlockTokenOf, validate } from "../lib/http";
import {
  hiddenGroupIds,
  isVisible,
  logActivity,
  ownedCollection,
  ownedDialIds,
  serializeCollections,
  serializeDials,
  type Dial,
} from "../lib/library";
import { uid } from "../middlewares/auth";
import { loadVisibleDials } from "./library";

const router: IRouter = Router();

async function collectionOut(userId: string, id: string, unlockToken: string | null) {
  const c = await collectionsRepo.owned(currentStore(), userId, id);
  const hidden = await hiddenGroupIds(userId, unlockToken);
  return (await serializeCollections([c!], hidden))[0]!;
}

router.get("/collections", async (req, res) => {
  const userId = uid(req);
  const rows = (await collectionsRepo.list(currentStore(), userId)).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  res.json(await serializeCollections(rows, await hiddenGroupIds(userId, unlockTokenOf(req))));
});

router.post("/collections", async (req, res) => {
  const body = validate(CreateCollectionBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const st = currentStore();
  const c = await collectionsRepo.create(st, userId, {
    name: body.name.trim(),
    description: body.description?.trim() || null,
    color: body.color ?? null,
    icon: body.icon ?? null,
  });
  const ids = await ownedDialIds(userId, body.dialIds ?? []);
  if (ids.length) await collectionsRepo.addItems(st, userId, c.id, ids);
  await logActivity(userId, "collection", `Created collection "${c.name}"${ids.length ? ` with ${ids.length} links` : ""}`);
  res.status(201).json(await collectionOut(userId, c.id, unlockTokenOf(req)));
});

const titleCase = (s: string) => s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

router.get("/collections/suggestions", async (req, res) => {
  const userId = uid(req);
  const { dials } = await loadVisibleDials(userId, unlockTokenOf(req));
  const existing = await collectionsRepo.list(currentStore(), userId);
  const taken = new Set(existing.map((e) => e.name.toLowerCase()));

  type Bucket = { key: string; name: string; basis: "tag" | "category" | "domain" | "content_type"; reason: (n: number) => string; dials: Dial[] };
  const buckets = new Map<string, Bucket>();
  const add = (key: string, init: Omit<Bucket, "dials" | "key">, d: Dial) => {
    const b = buckets.get(key) ?? { key, ...init, dials: [] };
    b.dials.push(d);
    buckets.set(key, b);
  };
  for (const d of dials) {
    for (const t of d.tags) add(`tag:${t}`, { name: titleCase(t), basis: "tag", reason: (n) => `${n} links tagged “${t}”` }, d);
    if (d.category && d.category !== "Other")
      add(`category:${d.category}`, { name: d.category, basis: "category", reason: (n) => `${n} links about ${d.category}` }, d);
    add(`domain:${d.domain}`, { name: `From ${d.domain}`, basis: "domain", reason: (n) => `${n} links from ${d.domain}` }, d);
    if (d.contentType && !["Homepage", "Article"].includes(d.contentType))
      add(
        `type:${d.contentType}`,
        { name: `All ${d.contentType === "Docs" ? "docs" : `${d.contentType.toLowerCase()}s`}`, basis: "content_type", reason: (n) => `${n} saved ${d.contentType!.toLowerCase()} links` },
        d,
      );
  }
  const minSize: Record<Bucket["basis"], number> = { tag: 4, category: 6, domain: 4, content_type: 5 };
  const suggestions = [...buckets.values()]
    .filter((b) => b.dials.length >= minSize[b.basis] && b.dials.length < Math.max(dials.length * 0.8, 6) && !taken.has(b.name.toLowerCase()))
    .sort((a, b) => b.dials.length + (a.basis === "tag" ? -2 : 0) - (a.dials.length + (b.basis === "tag" ? -2 : 0)))
    .slice(0, 10)
    .map((b) => ({
      key: b.key,
      name: b.name,
      reason: b.reason(b.dials.length),
      basis: b.basis,
      dialIds: b.dials.map((d) => d.id),
      sampleThumbnails: b.dials
        .map((d) => d.thumbnailUrl)
        .filter((t): t is string => !!t)
        .slice(0, 4),
    }));
  res.json(suggestions);
});

router.get("/collections/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const userId = uid(req);
  const st = currentStore();
  if (!(await ownedCollection(userId, id))) return notFound(res, "Collection not found");
  const hidden = await hiddenGroupIds(userId, unlockTokenOf(req));
  const items = await collectionsRepo.items(st, userId, { collectionIds: [id] }); // sorted by addedAt
  const byId = new Map((await dialsRepo.byIds(st, userId, items.map((i) => i.dialId))).map((d) => [d.id, d]));
  const dials = items.map((i) => byId.get(i.dialId)).filter((d): d is Dial => !!d && isVisible(d, hidden));
  res.json({ collection: await collectionOut(userId, id, unlockTokenOf(req)), dials: await serializeDials(dials) });
});

router.patch("/collections/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const body = validate(UpdateCollectionBody, req.body, res);
  if (!body) return;
  if (!(await ownedCollection(uid(req), id))) return notFound(res, "Collection not found");
  const patch: Parameters<typeof collectionsRepo.update>[2] = {};
  if (body.name !== undefined) patch.name = body.name.trim();
  if (body.description !== undefined) patch.description = body.description ?? null;
  if (body.color !== undefined) patch.color = body.color ?? null;
  if (body.icon !== undefined) patch.icon = body.icon ?? null;
  if (Object.keys(patch).length) await collectionsRepo.update(currentStore(), id, patch);
  res.json(await collectionOut(uid(req), id, unlockTokenOf(req)));
});

router.delete("/collections/:id", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const c = await ownedCollection(uid(req), id);
  if (!c) return notFound(res, "Collection not found");
  await collectionsRepo.remove(currentStore(), uid(req), id);
  await logActivity(uid(req), "collection", `Deleted collection "${c.name}" (its links were kept)`);
  res.status(204).end();
});

router.post("/collections/:id/items", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const body = validate(AddCollectionItemsBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  if (!(await ownedCollection(userId, id))) return notFound(res, "Collection not found");
  const ids = await ownedDialIds(userId, body.dialIds);
  if (ids.length) {
    await collectionsRepo.addItems(currentStore(), userId, id, ids);
    await collectionsRepo.update(currentStore(), id, {}); // bumps updated_at
  }
  res.json(await collectionOut(userId, id, unlockTokenOf(req)));
});

router.post("/collections/:id/items/remove", async (req, res) => {
  const id = rowIdParam(req, res);
  if (!id) return;
  const body = validate(RemoveCollectionItemsBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  if (!(await ownedCollection(userId, id))) return notFound(res, "Collection not found");
  const ids = body.dialIds.map(String).filter((x) => /^\d+$/.test(x));
  if (ids.length) {
    await collectionsRepo.removeItems(currentStore(), userId, id, ids);
    await collectionsRepo.update(currentStore(), id, {});
  }
  res.json(await collectionOut(userId, id, unlockTokenOf(req)));
});

export default router;
