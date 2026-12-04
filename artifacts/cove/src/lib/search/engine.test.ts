import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SearchIndexItem } from "@workspace/api-client-react";
import { SearchEngine, parseLocalQuery } from "./engine";
import { mergeResults, toDial, type ResultItem } from "./results";

let nextId = 1;
function item(p: Partial<SearchIndexItem> & { title: string; url: string }): SearchIndexItem {
  return {
    id: nextId++, domain: new URL(p.url).hostname.replace(/^www\./, ""), tags: [], groupName: null, inbox: false, notes: null, description: null,
    category: null, contentType: null, faviconUrl: null, visitCount: 0, lastVisitedAt: null, createdAt: "2025-06-01T00:00:00.000Z", pinned: false, ...p,
  };
}

const NOW = Date.parse("2026-03-01");
const LIB = [
  item({ title: "Docker compose reference", url: "https://docs.docker.com/compose", tags: ["devops"], groupName: "Work", visitCount: 40, lastVisitedAt: "2026-02-25T00:00:00Z" }),
  item({ title: "Dribbble design inspiration", url: "https://dribbble.com", tags: ["design"], groupName: "Inspiration", visitCount: 3, lastVisitedAt: "2026-02-20T00:00:00Z" }),
  item({ title: "Google Drive", url: "https://drive.google.com", groupName: "Work", visitCount: 90, lastVisitedAt: "2026-02-28T00:00:00Z" }),
  item({ title: "Google Docs", url: "https://docs.google.com", groupName: "Work", visitCount: 20, lastVisitedAt: "2026-02-27T00:00:00Z" }),
  item({ title: "Hacker News", url: "https://news.ycombinator.com", visitCount: 300, lastVisitedAt: "2026-02-28T00:00:00Z" }),
  item({ title: "Rust by Example", url: "https://doc.rust-lang.org/rust-by-example", tags: ["rust"], groupName: "Learning" }),
];
const engine = new SearchEngine();
engine.load(LIB);
const titles = (q: string, limit = 12) => engine.query(q, limit, NOW).hits.map((h) => h.item.title);

describe("on-device search", () => {
  it("answers from the very first letter", () => {
    const t = titles("d");
    for (const want of ["Docker compose reference", "Dribbble design inspiration", "Google Drive", "Google Docs", "Rust by Example"]) assert.ok(t.includes(want), want);
    assert.ok(!t.includes("Hacker News"));
  });
  it("puts the links you open most first", () => {
    const t = titles("d");
    assert.equal(t[0], "Google Drive");
  });
  it("treats D and d alike", () => {
    assert.deepEqual(titles("D"), titles("d"));
  });
  it("finds initials, typos and domain pieces", () => {
    assert.equal(titles("gd")[0], "Google Drive");
    assert.equal(titles("hn")[0], "Hacker News");
    assert.ok(titles("dcoker").includes("Docker compose reference"));
    assert.ok(titles("ycomb").includes("Hacker News"));
  });
  it("applies #tag, @group and site: filters on the device", () => {
    assert.deepEqual(titles("#design"), ["Dribbble design inspiration"]);
    assert.deepEqual(titles("tag:rust"), ["Rust by Example"]);
    assert.deepEqual(titles("group:Learning"), ["Rust by Example"]);
    assert.deepEqual(titles("d site:dribbble.com"), ["Dribbble design inspiration"]);
    assert.deepEqual(titles("group:Work d").sort(), ["Docker compose reference", "Google Docs", "Google Drive"]);
  });
  it("leaves phrases, OR, exclusions and dates to the server", () => {
    for (const q of ['"docker compose"', "docker OR rust", "docker -rust", "docker saved this week", "most visited", "is:pinned", "has:note docker", "year:2025"]) {
      assert.equal(engine.query(q).serverOnly, true, q);
      assert.deepEqual(engine.query(q).hits, [], q);
    }
  });
  it("ignores filler words the server also drops", () => {
    assert.deepEqual(parseLocalQuery("find my docker links").tokens, ["docker"]);
  });
  it("respects the limit and returns the most used links for an empty search", () => {
    assert.equal(titles("d", 2).length, 2);
    assert.equal(engine.top(3).length, 3);
    assert.equal(engine.query("#design").hits.length, 1);
  });
  it("returns nothing for gibberish", () => {
    assert.deepEqual(titles("zqxj"), []);
  });
  it("searches 20,000 links quickly enough to run on every keystroke", () => {
    const big = new SearchEngine();
    big.load(Array.from({ length: 20_000 }, (_, i) => item({ title: `Item ${i} about topic${i % 97} and docs`, url: `https://site${i % 500}.example.com/p/${i}`, visitCount: i % 50 })));
    for (const q of ["d", "doc", "top", "gd"]) {
      const t0 = performance.now();
      big.query(q, 12, NOW);
      const ms = performance.now() - t0;
      assert.ok(ms < 400, `"${q}" took ${ms.toFixed(0)}ms`);
    }
  });
});

describe("merging the instant and deep answers", () => {
  const r = (id: number, extra: Partial<ResultItem> = {}): ResultItem => ({ dial: { ...toDial(LIB[0]!), id }, ...extra });
  const ids = (xs: ResultItem[]) => xs.map((x) => x.dial.id);

  it("returns whichever side has results", () => {
    assert.deepEqual(ids(mergeResults({ server: [r(1), r(2)], local: [], limit: 5 })), [1, 2]);
    assert.deepEqual(ids(mergeResults({ server: [], local: [r(3)], limit: 5 })), [3]);
  });
  it("lifts links both sides found and prefers the server's version", () => {
    const merged = mergeResults({ server: [r(1), r(2, { passage: { text: "from page", heading: null, charStart: 5 } })], local: [r(2), r(3)], limit: 5 });
    assert.equal(merged[0]!.dial.id, 2);
    assert.equal(merged[0]!.passage?.text, "from page");
  });
  it("keeps the previous top result on top when the server agrees it belongs near the top", () => {
    const merged = mergeResults({ server: [r(1), r(2), r(3)], local: [r(3), r(2), r(1)], stableTopId: 3, limit: 5 });
    assert.equal(merged[0]!.dial.id, 3);
  });
  it("does not keep a stale top result the server ranks far down", () => {
    const merged = mergeResults({ server: [r(1), r(2), r(3), r(9)], local: [r(9), r(1)], stableTopId: 9, limit: 5 });
    assert.notEqual(merged[0]!.dial.id, 9);
  });
  it("lets a pin for this query win", () => {
    const merged = mergeResults({ server: [r(5, { searchPinned: true }), r(1)], local: [r(1), r(2)], stableTopId: 1, limit: 5 });
    assert.equal(merged[0]!.dial.id, 5);
  });
  it("honours the limit", () => {
    assert.equal(mergeResults({ server: [r(1), r(2), r(3)], local: [r(4), r(5)], limit: 2 }).length, 2);
  });
});
