import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildCommands, type CommandContext } from "./commands";
import {
  commandText, filterSuggestions, highlightParts, looksLikeUrl, matchReasons, rowReason, toServerQuery, typingFilter, withoutFilter,
} from "./model";

function ctx(query: string, extra: Partial<CommandContext> = {}): CommandContext {
  const noop = () => undefined;
  return {
    query,
    commandMode: false,
    workspaces: [{ id: 1, name: "Personal" }, { id: 2, name: "Work" }],
    activeWorkspaceId: 1,
    themes: [{ id: "lagoon", name: "Lagoon" }, { id: "aurora", name: "Aurora" }],
    currentThemeId: "lagoon",
    pages: [{ href: "/library", label: "Library" }, { href: "/settings", label: "Settings" }],
    noResults: false,
    run: { switchWorkspace: noop, setTheme: noop, setMode: noop, saveUrl: noop, webSearch: noop, navigate: noop, addLink: noop, showShortcuts: noop },
    ...extra,
  };
}
const ids = (c: CommandContext) => buildCommands(c, 20).map((x) => x.id);

describe("buildCommands", () => {
  it("returns nothing for an empty query outside command mode", () => {
    assert.deepEqual(ids(ctx("")), []);
  });
  it("lists everything in command mode with no text", () => {
    const all = ids(ctx("", { commandMode: true }));
    assert.ok(all.includes("ws-2"));
    assert.ok(all.includes("go-/library"));
    assert.ok(all.includes("mode-dark"));
    assert.ok(!all.includes("ws-1"), "skips the active workspace");
  });
  it("matches workspaces, pages and themes by name", () => {
    assert.ok(ids(ctx("work")).includes("ws-2"));
    assert.ok(ids(ctx("go settings")).includes("go-/settings"));
    assert.ok(ids(ctx("theme aur")).includes("theme-aurora"));
    assert.ok(!ids(ctx("theme")).includes("theme-lagoon"), "skips the current theme");
    assert.ok(ids(ctx("dark")).includes("mode-dark"));
  });
  it("offers to save a typed web address and to search the web when nothing matched", () => {
    assert.ok(ids(ctx("github.com/cove")).includes("save-url"));
    assert.ok(!ids(ctx("hello")).includes("web"));
    assert.ok(ids(ctx("hello", { noResults: true })).includes("web"));
  });
  it("never leaves a short search with nothing to click", () => {
    assert.ok(ids(ctx("d", { noResults: true })).includes("web"));
    assert.ok(ids(ctx("zq", { noResults: true })).includes("web"));
    assert.ok(ids(ctx("se")).includes("go-/settings"), "two letters can reach a page");
  });
  it("only shows desktop commands when the desktop actions are passed in", () => {
    assert.ok(!ids(ctx("open cove")).includes("open-main"));
    const desktop = ctx("open cove");
    desktop.run.openMainWindow = () => undefined;
    assert.ok(ids(desktop).includes("open-main"));
  });
});

describe("query helpers", () => {
  it("reads command mode", () => {
    assert.equal(commandText("> theme"), "theme");
    assert.equal(commandText("theme"), null);
  });
  it("turns # and @ into filters for the server", () => {
    assert.equal(toServerQuery("#design @Work react"), "tag:design group:Work react");
    assert.equal(toServerQuery("c# tips"), "c# tips");
  });
  it("recognises web addresses but not filters", () => {
    assert.ok(looksLikeUrl("example.com"));
    assert.ok(looksLikeUrl("https://example.com/a?b=1"));
    assert.ok(!looksLikeUrl("site:github.com"));
    assert.ok(!looksLikeUrl("two words.com"));
  });
});

describe("filter autocomplete", () => {
  const src = { site: ["github.com", "gitlab.com", "news.ycombinator.com"], group: ["Work", "Side projects"], tag: ["design", "devops"] };
  it("finds the filter being typed", () => {
    assert.deepEqual(typingFilter("react site:gi"), { key: "site", partial: "gi", start: 6, prefix: "site:" });
    assert.equal(typingFilter("react")?.key, undefined);
    assert.equal(typingFilter("#de")?.key, "tag");
  });
  it("completes values and keeps the rest of the query", () => {
    const s = filterSuggestions("react site:gi", src);
    assert.deepEqual(s.map((x) => x.query), ["react site:github.com ", "react site:gitlab.com "]);
  });
  it("quotes values with spaces", () => {
    assert.equal(filterSuggestions("group:si", src)[0]?.query, 'group:"Side projects" ');
    assert.equal(filterSuggestions("@si", src)[0]?.query, 'group:"Side projects" ');
  });
  it("stops suggesting once the value is complete", () => {
    assert.deepEqual(filterSuggestions("tag:design", src), []);
  });
});

describe("filter chips", () => {
  it("removes a filter from the text", () => {
    assert.equal(withoutFilter("react site:github.com", { key: "site", value: "github.com", label: "on github.com" }), "react");
    assert.equal(withoutFilter("#design tips", { key: "tag", value: "design", label: "#design" }), "tips");
  });
  it("prefers the server's widen option", () => {
    const widen = [{ label: "Without “this week”", query: "react" }];
    assert.equal(withoutFilter("react saved this week", { key: "since", value: "7d", label: "this week" }, widen), "react");
  });
  it("gives up when the filter isn't in the text", () => {
    assert.equal(withoutFilter("react", { key: "since", value: "7d", label: "this week" }), null);
  });
});

describe("match reasons and highlighting", () => {
  it("translates field names into plain language", () => {
    assert.deepEqual(matchReasons(["content", "content", "nope"]).map((r) => r.label), ["Page text"]);
    assert.equal(rowReason(["title", "content"]), null);
    assert.equal(rowReason(["notes"])?.label, "Your note");
  });
  it("highlights search words, not filters", () => {
    const parts = highlightParts("React hooks guide", "react site:x.com");
    assert.deepEqual(parts, [{ text: "React", hit: true }, { text: " hooks guide", hit: false }]);
  });
  it("highlights word starts, one letter and initials", () => {
    const hit = (text: string, q: string) => highlightParts(text, q).filter((p) => p.hit).map((p) => p.text);
    assert.deepEqual(hit("Docker and Dribbble", "d"), ["D", "D"]);
    assert.deepEqual(hit("Google Drive", "gd"), ["G", "D"]);
    assert.deepEqual(highlightParts("Google Drive", "zz"), [{ text: "Google Drive", hit: false }]);
  });
});
