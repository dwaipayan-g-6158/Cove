import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bestPassage, detectLang, parseQuery, rankDials, splitPassages, widenOptions, words } from "../search";
import { dial } from "./fixtures";

describe("parseQuery", () => {
  it("keeps existing filters working", () => {
    const p = parseQuery("site:github.com tag:Rust react saved this week", new Date("2026-01-10"));
    assert.equal(p.site, "github.com");
    assert.deepEqual(p.tags, ["rust"]);
    assert.ok(p.createdAfter);
    assert.equal(p.text, "react");
  });

  it("reads phrases, OR and exclusions", () => {
    const p = parseQuery('"state machine" redux OR zustand -angular NOT vue');
    assert.deepEqual(p.clauses, [
      [{ value: "state machine", phrase: true }],
      [{ value: "redux", phrase: false }, { value: "zustand", phrase: false }],
    ]);
    assert.deepEqual(p.exclude.map((t) => t.value), ["angular", "vue"]);
  });

  it("reads has:, lang:, is: and negated site/tag", () => {
    const p = parseQuery("has:note lang:DE is:pinned -site:medium.com -tag:old recipes");
    assert.deepEqual(p.has, ["note"]);
    assert.equal(p.lang, "de");
    assert.equal(p.pinned, true);
    assert.deepEqual(p.excludeSites, ["medium.com"]);
    assert.deepEqual(p.excludeTags, ["old"]);
    assert.equal(p.text, "recipes");
  });

  it("never throws on odd input", () => {
    for (const q of ['"', "OR", "- -", "NOT", '"unclosed phrase', "a OR", "::::", "(a b"]) assert.doesNotThrow(() => parseQuery(q), q);
    assert.equal(parseQuery("OR rust").clauses.length, 1);
  });
});

describe("rankDials", () => {
  const lib = [
    dial({ title: "XState: state machines for JS", url: "https://stately.ai/docs" }),
    dial({ title: "Redux Toolkit", url: "https://redux-toolkit.js.org" }),
    dial({ title: "Zustand bear necessities", url: "https://github.com/pmndrs/zustand" }),
    dial({ title: "Angular state with Redux", url: "https://angular.dev/redux" }),
    dial({ title: "My note link", url: "https://example.com/n", notes: "remember this" }),
  ];
  const titles = (q: string) => rankDials(lib, parseQuery(q), null).map((r) => r.dial.title);

  it("matches phrases exactly", () => {
    assert.deepEqual(titles('"state machines"'), ["XState: state machines for JS"]);
  });
  it("OR returns either side, exclusions remove", () => {
    const t = titles("redux OR zustand -angular");
    assert.ok(t.includes("Redux Toolkit") && t.includes("Zustand bear necessities"));
    assert.ok(!t.includes("Angular state with Redux"));
  });
  it("is still typo tolerant", () => {
    assert.equal(titles("zustnad")[0], "Zustand bear necessities");
  });
  it("has:note filters", () => {
    assert.deepEqual(titles("has:note"), ["My note link"]);
  });
});

describe("rankDials: short queries (the 'D' bug)", () => {
  const NOW = new Date("2026-03-01");
  const lib = [
    dial({ title: "Docker compose reference", url: "https://docs.docker.com/compose", visitCount: 40, lastVisitedAt: new Date("2026-02-25") }),
    dial({ title: "Dribbble design inspiration", url: "https://dribbble.com", visitCount: 3, lastVisitedAt: new Date("2026-02-20") }),
    dial({ title: "Google Drive", url: "https://drive.google.com", visitCount: 90, lastVisitedAt: new Date("2026-02-28") }),
    dial({ title: "Google Docs", url: "https://docs.google.com", visitCount: 20, lastVisitedAt: new Date("2026-02-27") }),
    dial({ title: "Hacker News", url: "https://news.ycombinator.com", visitCount: 300, lastVisitedAt: new Date("2026-02-28") }),
    dial({ title: "Rust by Example", url: "https://doc.rust-lang.org/rust-by-example" }),
  ];
  const titles = (q: string) => rankDials(lib, parseQuery(q, NOW), null, NOW).map((r) => r.dial.title);

  it("a single letter finds words and domains that start with it", () => {
    const t = titles("d");
    for (const want of ["Docker compose reference", "Dribbble design inspiration", "Google Drive", "Google Docs", "Rust by Example"]) {
      assert.ok(t.includes(want), `${want} should match "d"`);
    }
    assert.ok(!t.includes("Hacker News"));
  });
  it("orders one-letter matches by how much you use them", () => {
    const t = titles("d");
    assert.ok(t.indexOf("Google Drive") < t.indexOf("Dribbble design inspiration"));
  });
  it("upper case gives the same results", () => {
    assert.deepEqual(titles("D"), titles("d"));
  });
  it("initials find the link", () => {
    assert.equal(titles("gd")[0], "Google Drive");
    assert.equal(titles("hn")[0], "Hacker News");
  });
  it("a stray single letter doesn't hide results", () => {
    assert.ok(titles("a docker").includes("Docker compose reference"));
  });
  it("a single letter still obeys filters", () => {
    assert.deepEqual(titles("d site:dribbble.com"), ["Dribbble design inspiration"]);
  });
});

describe("helpers", () => {
  it("splits CJK text into words", () => {
    assert.ok(words("我喜欢编程语言").length > 1);
    assert.deepEqual(words("Café Crème"), ["cafe", "creme"]);
  });
  it("detects language", () => {
    assert.equal(detectLang("The quick brown fox and the lazy dog is in the garden with you"), "en");
    assert.equal(detectLang("Der Hund und die Katze ist nicht mit den Kindern auf der Straße"), "de");
    assert.equal(detectLang("这是一个关于编程语言和软件开发的中文页面内容"), "zh");
    assert.equal(detectLang("short"), null);
  });
  it("splits passages and finds the matching one", () => {
    const text = `${"Intro sentence about nothing. ".repeat(30)}The real topic is index tuning for Postgres. ${"Outro filler here. ".repeat(30)}`;
    assert.ok(splitPassages(text).length > 1);
    const p = bestPassage(dial({ title: "x", url: "https://e.com", pageText: text }), parseQuery("index tuning"));
    assert.ok(p && p.text.includes("index tuning"));
    assert.ok(p!.charStart > 0);
  });
  it("offers ways to widen a search", () => {
    const raw = 'site:github.com "exact words" -beta';
    const opts = widenOptions(raw, parseQuery(raw));
    assert.ok(opts.length >= 2);
    assert.ok(opts.every((o) => o.query !== raw));
  });
});
