import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lucideNamesIn, lucideSubset, type IconSet } from "./icon-subset";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const set: IconSet = {
  prefix: "lucide",
  width: 24,
  height: 24,
  icons: { home: { body: "<path d='h'/>" }, "square-activity": { body: "<path d='s'/>" }, star: { body: "<path d='st'/>" }, unused: { body: "<path d='u'/>" } },
  aliases: { activity: { parent: "square-activity" }, "activity-2": { parent: "activity" } },
};

describe("lucideNamesIn", () => {
  it("finds every lucide icon name in source text, once, sorted", () => {
    const text = `<Icon icon="lucide:home" /> const A = ["lucide:gamepad-2", "lucide:home"]; import x from "lucide-react"; "lucide:" 'lucide:Star'`;
    assert.deepEqual(lucideNamesIn(text), ["gamepad-2", "home"]);
  });
});

describe("lucideSubset", () => {
  it("keeps the named icons, the width and height, and nothing else", () => {
    const { subset, missing } = lucideSubset(set, ["home", "star"]);
    assert.deepEqual(missing, []);
    assert.equal(subset.prefix, "lucide");
    assert.equal(subset.width, 24);
    assert.deepEqual(Object.keys(subset.icons).sort(), ["home", "star"]);
    assert.equal(subset.aliases, undefined);
  });

  it("follows an alias, even through another alias, to the icon it points at", () => {
    const { subset, missing } = lucideSubset(set, ["activity-2"]);
    assert.deepEqual(missing, []);
    assert.deepEqual(Object.keys(subset.icons), ["square-activity"]);
    assert.deepEqual(subset.aliases, { "activity-2": { parent: "activity" }, activity: { parent: "square-activity" } });
  });

  it("reports a name the set does not have", () => {
    assert.deepEqual(lucideSubset(set, ["home", "nope"]).missing, ["nope"]);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("the icons the app uses", () => {
  const lucide = createRequire(import.meta.url)("@iconify-json/lucide/icons.json") as IconSet;
  const names = [...new Set(sourceFiles(SRC).flatMap((f) => lucideNamesIn(readFileSync(f, "utf8"))))].sort();

  it("all exist in the icon set (a typo would draw nothing)", () => {
    assert.ok(names.length > 100, "found " + names.length + " names");
    assert.deepEqual(lucideSubset(lucide, names).missing, []);
  });

  it("are a small part of the set, so bundling them is cheap", () => {
    const bytes = JSON.stringify(lucideSubset(lucide, names).subset).length;
    assert.ok(bytes < 120_000, "subset is " + bytes + " bytes");
  });
});
