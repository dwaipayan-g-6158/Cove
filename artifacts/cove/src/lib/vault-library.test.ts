import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Dial, Group, Workspace } from "@workspace/api-client-react";
import { arrangeLibrary, initialsOf } from "./vault-library";

const ws = (id: string, position: number, over: Partial<Workspace> = {}): Workspace =>
  ({ id, name: "ws" + id, icon: null, color: null, themeId: null, position, backgroundLight: null, backgroundDark: null, autoStart: null, autoEnd: null, autoDays: [], groupCount: 0, createdAt: "2026-01-01T00:00:00.000Z", ...over });
const grp = (id: string, workspaceId: string | null, position: number, over: Partial<Group> = {}): Group =>
  ({ id, workspaceId, name: "grp" + id, color: null, icon: null, position, dialCount: 0, isLocked: false, shareEnabled: false, shareSlug: null, createdAt: "2026-01-01T00:00:00.000Z", ...over });
const dial = (id: string, groupId: string | null, position: number, over: Partial<Dial> = {}): Dial =>
  ({
    id, groupId, groupName: null, url: "https://example.com/" + id, title: "Title " + id, description: null, notes: null, inbox: false, domain: "example.com",
    faviconUrl: null, thumbnailUrl: null, thumbnailSource: "none", siteColor: null, siteDark: null, siteLayout: null, category: null, contentType: null,
    tags: [], pinned: false, position, visitCount: 0, lastVisitedAt: null, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    healthStatus: "unknown", httpStatus: null, finalUrl: null, healthCheckedAt: null, healthNote: null, enrichmentStatus: "done", collectionIds: [], ...over,
  }) as Dial;
const ids = (xs: Array<{ id: string }>) => xs.map((x) => x.id);

describe("arrangeLibrary: a person's library laid out the way they see it", () => {
  it("orders workspaces, groups and dials by position, not input order", () => {
    const lib = arrangeLibrary({
      workspaces: [ws("2", 1), ws("1", 0)],
      groups: [grp("20", "1", 1), grp("10", "1", 0), grp("30", "2", 0)],
      dials: [dial("b", "10", 1), dial("a", "10", 0), dial("c", "20", 0)],
    });
    assert.deepEqual(lib.sections.map((s) => s.workspace.id), ["1", "2"]);
    assert.deepEqual(lib.sections[0]!.groups.map((g) => g.group.id), ["10", "20"]);
    assert.deepEqual(ids(lib.sections[0]!.groups[0]!.dials), ["a", "b"]);
  });

  it("inbox collects dials with inbox true or no group, and they leave their group", () => {
    const lib = arrangeLibrary({
      workspaces: [ws("1", 0)],
      groups: [grp("10", "1", 0)],
      dials: [dial("kept", "10", 0), dial("flagged", "10", 1, { inbox: true }), dial("ungrouped", null, 0)],
    });
    assert.deepEqual(ids(lib.sections[0]!.groups[0]!.dials), ["kept"]);
    assert.deepEqual(ids(lib.inbox).sort(), ["flagged", "ungrouped"]);
  });

  it("lists the inbox newest first, like the Inbox page", () => {
    const lib = arrangeLibrary({
      workspaces: [],
      groups: [],
      dials: [dial("old", null, 0, { createdAt: "2026-01-01T00:00:00.000Z" }), dial("new", null, 1, { createdAt: "2026-03-01T00:00:00.000Z" }), dial("mid", null, 2, { createdAt: "2026-02-01T00:00:00.000Z" })],
    });
    assert.deepEqual(ids(lib.inbox), ["new", "mid", "old"]);
  });

  it("a dial whose group is missing goes to other.dials", () => {
    const lib = arrangeLibrary({ workspaces: [ws("1", 0)], groups: [grp("10", "1", 0)], dials: [dial("lost", "99", 0)] });
    assert.deepEqual(ids(lib.other.dials), ["lost"]);
    assert.deepEqual(lib.inbox, []);
  });

  it("a group with a null or unknown workspaceId goes to other.groups, dials included", () => {
    const lib = arrangeLibrary({
      workspaces: [ws("1", 0)],
      groups: [grp("10", null, 0), grp("11", "404", 1)],
      dials: [dial("a", "10", 0), dial("b", "11", 0)],
    });
    assert.deepEqual(lib.sections[0]!.groups, []);
    assert.deepEqual(lib.other.groups.map((g) => g.group.id), ["10", "11"]);
    assert.deepEqual(ids(lib.other.groups[0]!.dials), ["a"]);
    assert.equal(lib.matchCount, 2);
  });

  it("keeps empty groups and empty workspaces when there is no filter", () => {
    const lib = arrangeLibrary({ workspaces: [ws("1", 0), ws("2", 1)], groups: [grp("10", "1", 0)], dials: [] });
    assert.equal(lib.sections.length, 2);
    assert.deepEqual(lib.sections[0]!.groups.map((g) => g.group.id), ["10"]);
    assert.equal(lib.matchCount, 0);
  });

  it("an empty or whitespace-only filter is no filter", () => {
    const input = { workspaces: [ws("1", 0)], groups: [grp("10", "1", 0)], dials: [] as Dial[] };
    assert.equal(arrangeLibrary(input, "").sections[0]!.groups.length, 1);
    assert.equal(arrangeLibrary(input, "   ").sections[0]!.groups.length, 1);
  });

  it("a filter drops empty groups and workspaces left with no groups, and matchCount counts what is visible", () => {
    const lib = arrangeLibrary(
      {
        workspaces: [ws("1", 0), ws("2", 1)],
        groups: [grp("10", "1", 0), grp("20", "2", 0)],
        dials: [dial("hit", "10", 0, { title: "Quarterly report" }), dial("miss", "20", 0, { title: "Other" }), dial("inboxHit", null, 0, { title: "report draft" })],
      },
      "report",
    );
    assert.deepEqual(lib.sections.map((s) => s.workspace.id), ["1"]);
    assert.deepEqual(ids(lib.sections[0]!.groups[0]!.dials), ["hit"]);
    assert.deepEqual(ids(lib.inbox), ["inboxHit"]);
    assert.equal(lib.matchCount, 2);
  });

  it("matches title, url, domain, group name and tags, case-insensitively", () => {
    const input = {
      workspaces: [ws("1", 0)],
      groups: [grp("10", "1", 0, { name: "Reading List" })],
      dials: [
        dial("t", "10", 0, { title: "Rust Book" }),
        dial("u", "10", 1, { url: "https://docs.example.org/guide" }),
        dial("d", "10", 2, { domain: "kernel.dev" }),
        dial("g", "10", 3),
        dial("x", "10", 4, { tags: ["Climbing"] }),
      ],
    };
    const hits = (f: string) => arrangeLibrary(input, f).sections[0]?.groups[0]?.dials.map((d) => d.id) ?? [];
    assert.deepEqual(hits("RUST"), ["t"]);
    assert.deepEqual(hits("docs.example.org"), ["u"]);
    assert.deepEqual(hits("kernel"), ["d"]);
    assert.deepEqual(hits("reading list"), ["t", "u", "d", "g", "x"]);
    assert.deepEqual(hits("climb"), ["x"]);
  });

  it("a filter that matches nothing leaves every bucket empty", () => {
    const lib = arrangeLibrary(
      { workspaces: [ws("1", 0)], groups: [grp("10", "1", 0), grp("11", null, 0)], dials: [dial("a", "10", 0), dial("b", null, 0), dial("c", "99", 0)] },
      "zzz-no-such-thing",
    );
    assert.deepEqual(lib.sections, []);
    assert.deepEqual(lib.inbox, []);
    assert.deepEqual(lib.other, { groups: [], dials: [] });
    assert.equal(lib.matchCount, 0);
  });
});

describe("initialsOf: the letters on a person's avatar", () => {
  it("uses the first letter of the first two words of the name", () => {
    assert.equal(initialsOf("Asha R.", "asha@acme.test"), "AR");
    assert.equal(initialsOf("chitra", "c@acme.test"), "C");
    assert.equal(initialsOf("Mary Jane Watson", "mj@acme.test"), "MJ");
  });
  it("falls back to the email's local part, split on dots, dashes and underscores", () => {
    assert.equal(initialsOf(null, "bala@acme.test"), "B");
    assert.equal(initialsOf(null, "dinesh.p@acme.test"), "DP");
    assert.equal(initialsOf("  ", "ravi_k-s@acme.test"), "RK");
  });
  it("is a question mark when there is nothing to use", () => {
    assert.equal(initialsOf(null, ""), "?");
    assert.equal(initialsOf("", "@acme.test"), "?");
  });
});
