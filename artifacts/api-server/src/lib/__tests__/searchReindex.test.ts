import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore, runWithStore, searchRepo, T, type Row } from "@workspace/datastore";
import { backfillSearchIndex, indexStatus, reindexMissing } from "../searchIndex";

const realFetch = globalThis.fetch;
const realKey = process.env["EMBEDDINGS_API_KEY"];

beforeEach(() => {
  // A fake embeddings endpoint: one fixed vector per input text.
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const inputs = (JSON.parse(String(init?.body)) as { input: string[] }).input;
    return new Response(JSON.stringify({ data: inputs.map((_, index) => ({ index, embedding: [1, 0, 0] })) }), { status: 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env["EMBEDDINGS_API_KEY"];
  else process.env["EMBEDDINGS_API_KEY"] = realKey;
});

const until = async (ok: () => Promise<boolean>) => {
  for (let i = 0; i < 150; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail("indexing did not finish");
};

/** One user with: a link indexed before any key existed (no vectors), a link already embedded, a link not indexed
 *  at all, and a link still being enriched. */
async function library(st: MemoryStore) {
  await st.insert(T.users, { user_key: "u1" });
  const add = (host: string, enrichment_status = "done") =>
    st.insert<Row>(T.dials, { user_key: "u1", url: `https://${host}/`, normalized_url: `https://${host}/`, title: host, domain: host, enrichment_status });
  const noVectors = await add("a.example.com");
  const embedded = await add("b.example.com");
  const notIndexed = await add("c.example.com");
  const enriching = await add("d.example.com", "processing");
  const passage = (embedding: number[] | null) => [{ ord: 0, heading: null, text: "summary", charStart: -1, embedding }];
  await searchRepo.passages.replace(st, "u1", String(noVectors.id), passage(null));
  await searchRepo.passages.replace(st, "u1", String(embedded.id), passage([1, 0, 0]));
  return { noVectors, embedded, notIndexed, enriching };
}

describe("links indexed before an embeddings key was set", () => {
  it("reindexMissing embeds them (and the unindexed ones), skipping links still enriching", async () => {
    process.env["EMBEDDINGS_API_KEY"] = "test-key";
    const st = new MemoryStore();
    await runWithStore(st, async () => {
      await library(st);
      assert.equal((await indexStatus("u1")).embeddedDials, 1);
      assert.equal(await reindexMissing("u1"), 2, "the link with no vectors and the link never indexed");
      await until(async () => (await indexStatus("u1")).embeddedDials === 3);
      assert.deepEqual(await indexStatus("u1"), { semanticEnabled: true, totalDials: 4, indexedDials: 3, embeddedDials: 3 });
      assert.equal(await reindexMissing("u1"), 0, "nothing left to do");
    });
  });

  it("reindexMissing does nothing when meaning-based search is not set up", async () => {
    delete process.env["EMBEDDINGS_API_KEY"];
    const st = new MemoryStore();
    await runWithStore(st, async () => {
      await library(st);
      assert.equal(await reindexMissing("u1"), 0);
      assert.equal((await indexStatus("u1")).indexedDials, 2);
    });
  });

  it("the boot backfill also covers them once a key is set", async () => {
    process.env["EMBEDDINGS_API_KEY"] = "test-key";
    const st = new MemoryStore();
    await runWithStore(st, async () => {
      await library(st);
      assert.equal(await backfillSearchIndex(), 2);
      await until(async () => (await indexStatus("u1")).embeddedDials === 3);
    });
  });

  it("the boot backfill without a key still only indexes links that have no passages", async () => {
    delete process.env["EMBEDDINGS_API_KEY"];
    const st = new MemoryStore();
    await runWithStore(st, async () => {
      await library(st);
      assert.equal(await backfillSearchIndex(), 1, "only the link that was never indexed");
    });
  });
});
