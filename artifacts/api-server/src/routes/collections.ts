import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { collectionItemsTable, collectionsTable, db, dialsTable, type Dial } from "@workspace/db";
import { AddCollectionItemsBody, CreateCollectionBody, RemoveCollectionItemsBody, UpdateCollectionBody } from "@workspace/api-zod";
import { idParam, notFound, unlockTokenOf, validate } from "../lib/http";
import { hiddenGroupIds, logActivity, ownedCollection, ownedDialIds, serializeCollections, serializeDials } from "../lib/library";
import { uid } from "../middlewares/auth";
import { loadVisibleDials } from "./library";

const router: IRouter = Router();

async function collectionOut(userId: string, id: number, unlockToken: string | null) {
  const [c] = await db.select().from(collectionsTable).where(eq(collectionsTable.id, id));
  const hidden = await hiddenGroupIds(userId, unlockToken);
  return (await serializeCollections([c!], hidden))[0]!;
}

router.get("/collections", async (req, res) => {
  const userId = uid(req);
  const rows = await db
    .select()
    .from(collectionsTable)
    .where(eq(collectionsTable.userId, userId))
    .orderBy(desc(collectionsTable.updatedAt));
  res.json(await serializeCollections(rows, await hiddenGroupIds(userId, unlockTokenOf(req))));
});

router.post("/collections", async (req, res) => {
  const body = validate(CreateCollectionBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  const [c] = await db
    .insert(collectionsTable)
    .values({
      userId,
      name: body.name.trim(),
      description: body.description?.trim() || null,
      color: body.color ?? null,
      icon: body.icon ?? null,
    })
    .returning();
  const ids = await ownedDialIds(userId, body.dialIds ?? []);
  if (ids.length) await db.insert(collectionItemsTable).values(ids.map((dialId) => ({ collectionId: c!.id, dialId })));
  await logActivity(userId, "collection", `Created collection "${c!.name}"${ids.length ? ` with ${ids.length} links` : ""}`);
  res.status(201).json(await collectionOut(userId, c!.id, unlockTokenOf(req)));
});

const titleCase = (s: string) => s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

router.get("/collections/suggestions", async (req, res) => {
  const userId = uid(req);
  const { dials } = await loadVisibleDials(userId, unlockTokenOf(req));
  const existing = await db.select({ name: collectionsTable.name }).from(collectionsTable).where(eq(collectionsTable.userId, userId));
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
  const id = idParam(req, res);
  if (!id) return;
  const userId = uid(req);
  if (!(await ownedCollection(userId, id))) return notFound(res, "Collection not found");
  const hidden = await hiddenGroupIds(userId, unlockTokenOf(req));
  const rows = await db
    .select({ dial: dialsTable })
    .from(collectionItemsTable)
    .innerJoin(dialsTable, eq(dialsTable.id, collectionItemsTable.dialId))
    .where(eq(collectionItemsTable.collectionId, id))
    .orderBy(asc(collectionItemsTable.addedAt));
  const dials = rows.map((r) => r.dial).filter((d) => d.groupId === null || !hidden.includes(d.groupId));
  res.json({ collection: await collectionOut(userId, id, unlockTokenOf(req)), dials: await serializeDials(dials) });
});

router.patch("/collections/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = validate(UpdateCollectionBody, req.body, res);
  if (!body) return;
  if (!(await ownedCollection(uid(req), id))) return notFound(res, "Collection not found");
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) patch.name = body.name.trim();
  if (body.description !== undefined) patch.description = body.description;
  if (body.color !== undefined) patch.color = body.color;
  if (body.icon !== undefined) patch.icon = body.icon;
  if (Object.keys(patch).length) await db.update(collectionsTable).set(patch).where(eq(collectionsTable.id, id));
  res.json(await collectionOut(uid(req), id, unlockTokenOf(req)));
});

router.delete("/collections/:id", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const c = await ownedCollection(uid(req), id);
  if (!c) return notFound(res, "Collection not found");
  await db.delete(collectionsTable).where(eq(collectionsTable.id, id));
  await logActivity(uid(req), "collection", `Deleted collection "${c.name}" (its links were kept)`);
  res.status(204).end();
});

router.post("/collections/:id/items", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = validate(AddCollectionItemsBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  if (!(await ownedCollection(userId, id))) return notFound(res, "Collection not found");
  const ids = await ownedDialIds(userId, body.dialIds);
  if (ids.length) {
    await db
      .insert(collectionItemsTable)
      .values(ids.map((dialId) => ({ collectionId: id, dialId })))
      .onConflictDoNothing();
    await db.update(collectionsTable).set({ updatedAt: new Date() }).where(eq(collectionsTable.id, id));
  }
  res.json(await collectionOut(userId, id, unlockTokenOf(req)));
});

router.post("/collections/:id/items/remove", async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = validate(RemoveCollectionItemsBody, req.body, res);
  if (!body) return;
  const userId = uid(req);
  if (!(await ownedCollection(userId, id))) return notFound(res, "Collection not found");
  if (body.dialIds.length) {
    await db
      .delete(collectionItemsTable)
      .where(and(eq(collectionItemsTable.collectionId, id), inArray(collectionItemsTable.dialId, body.dialIds)));
    await db.update(collectionsTable).set({ updatedAt: new Date() }).where(eq(collectionsTable.id, id));
  }
  res.json(await collectionOut(userId, id, unlockTokenOf(req)));
});

export default router;
