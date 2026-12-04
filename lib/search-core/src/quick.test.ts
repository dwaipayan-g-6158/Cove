import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { frecency, highlightRanges, prepareQuickDoc, quickScore, rrfMerge, words, type QuickDocInput } from "./index";

const doc = (p: Partial<QuickDocInput> & { title: string; url: string }) =>
  prepareQuickDoc({ domain: new URL(p.url).hostname.replace(/^www\./, ""), ...p });
const rank = (q: string, lib: Array<ReturnType<typeof doc> & { name: string }>) =>
  lib
    .map((d) => ({ d, hit: quickScore(words(q), d) }))
    .filter((x) => x.hit)
    .sort((a, b) => b.hit!.score - a.hit!.score)
    .map((x) => x.d.name);
const named = (name: string, p: Parameters<typeof doc>[0]) => ({ name, ...doc(p) });

const LIB = [
  named("docker", { title: "Docker compose reference", url: "https://docs.docker.com/compose" }),
  named("dribbble", { title: "Dribbble design inspiration", url: "https://dribbble.com" }),
  named("gdrive", { title: "Google Drive", url: "https://drive.google.com" }),
  named("gdocs", { title: "Google Docs", url: "https://docs.google.com" }),
  named("hn", { title: "Hacker News", url: "https://news.ycombinator.com" }),
  named("react", { title: "React docs: Thinking in React", url: "https://react.dev/learn" }),
  named("yc", { title: "Y Combinator", url: "https://www.ycombinator.com" }),
  named("mdn", { title: "Web docs", url: "https://developer.mozilla.org", tags: ["frontend"] }),
];

describe("quickScore", () => {
  it("matches the start of a word from a single letter", () => {
    const hits = rank("d", LIB);
    for (const n of ["docker", "dribbble", "gdrive", "gdocs", "react", "mdn"]) assert.ok(hits.includes(n), `${n} should match "d"`);
    assert.ok(!hits.includes("hn"));
  });
  it("is case and accent insensitive", () => {
    assert.deepEqual(rank("D", LIB), rank("d", LIB));
    assert.ok(rank("cafe", [named("c", { title: "Café Crème", url: "https://cafe.fr" })]).includes("c"));
  });
  it("matches initials", () => {
    assert.equal(rank("gd", LIB)[0], "gdrive");
    assert.ok(rank("hn", LIB).includes("hn"));
    assert.ok(rank("yc", LIB).includes("yc"));
  });
  it("matches domain labels and word starts", () => {
    assert.ok(rank("ycomb", LIB).includes("hn"), "news.ycombinator.com");
    assert.ok(rank("moz", LIB).includes("mdn"));
  });
  it("ranks exact words above prefixes", () => {
    assert.equal(rank("docker", LIB)[0], "docker");
    assert.ok(rank("dock", LIB).includes("docker"));
  });
  it("tolerates typos from four letters and ordered letters from three", () => {
    assert.ok(rank("dcoker", LIB).includes("docker"));
    assert.ok(rank("dkr", LIB).includes("docker"));
    assert.ok(!rank("zq", LIB).length);
  });
  it("lets a stray single letter be optional unless it is the last word", () => {
    assert.ok(rank("a docker", LIB).includes("docker"));
    assert.ok(rank("docker d", LIB).includes("docker"));
    assert.ok(!rank("docker q", LIB).includes("docker"));
  });
  it("searches tags and notes", () => {
    assert.ok(rank("front", LIB).includes("mdn"));
  });
  it("scores 50,000 links quickly enough to run on every keystroke", () => {
    const big = Array.from({ length: 50_000 }, (_, i) => doc({ title: `Item ${i} about topic${i % 97} and docs`, url: `https://site${i % 500}.example.com/p/${i}` }));
    for (const q of ["d", "doc", "top"]) {
      const tokens = words(q);
      const t0 = performance.now();
      let n = 0;
      for (const d of big) if (quickScore(tokens, d)) n++;
      const ms = performance.now() - t0;
      assert.ok(n > 0);
      assert.ok(ms < 600, `"${q}" took ${ms.toFixed(0)}ms`);
    }
  });
});

describe("frecency", () => {
  const now = Date.parse("2026-03-01");
  const base = { createdAt: new Date("2025-01-01") };
  it("rewards recent opens over old ones with the same count", () => {
    const recent = frecency({ ...base, visitCount: 10, lastVisitedAt: new Date("2026-02-28") }, now);
    const old = frecency({ ...base, visitCount: 10, lastVisitedAt: new Date("2025-06-01") }, now);
    assert.ok(recent > old);
  });
  it("grows slowly with visits and lifts pinned links", () => {
    const a = frecency({ ...base, visitCount: 1, lastVisitedAt: new Date("2026-02-28") }, now);
    const b = frecency({ ...base, visitCount: 100, lastVisitedAt: new Date("2026-02-28") }, now);
    assert.ok(b > a && b < a * 10);
    assert.ok(frecency({ ...base, visitCount: 0, pinned: true }, now) > frecency({ ...base, visitCount: 0 }, now));
  });
});

describe("rrfMerge", () => {
  const key = (x: { id: number }) => x.id;
  it("combines lists and rewards items found in both", () => {
    const merged = rrfMerge([[{ id: 1 }, { id: 2 }, { id: 3 }], [{ id: 3 }, { id: 4 }]], key);
    // 3 is in both lists; 2 and 4 tie for second place, so the one seen first (2) wins.
    assert.deepEqual(merged.map(key), [3, 1, 2, 4]);
  });
  it("keeps the previous top result first when it is still present", () => {
    const merged = rrfMerge([[{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 1 }]], key, { stableTopId: 2 });
    assert.equal(merged[0]!.id, 2);
    assert.equal(rrfMerge([[{ id: 1 }]], key, { stableTopId: 99 })[0]!.id, 1);
  });
  it("honours weights and limit", () => {
    const merged = rrfMerge([[{ id: 1 }], [{ id: 2 }]], key, { weights: [1, 3], limit: 1 });
    assert.deepEqual(merged.map(key), [2]);
  });
});

describe("highlightRanges", () => {
  const marked = (text: string, q: string) => highlightRanges(text, words(q)).map((r) => text.slice(r.start, r.end));
  it("marks word starts, including one letter for the last word", () => {
    assert.deepEqual(marked("Docker and Dribbble", "d"), ["D", "D"]);
    assert.deepEqual(marked("React hooks guide", "react"), ["React"]);
  });
  it("marks initials", () => {
    assert.deepEqual(marked("Google Drive", "gd"), ["G", "D"]);
  });
  it("marks pieces inside words for 3+ letters", () => {
    assert.deepEqual(marked("Kubernetes", "ber"), ["ber"]);
  });
});
