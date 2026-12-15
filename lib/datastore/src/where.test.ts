import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compileWhere, UnsupportedZcqlError } from "./where";
import { inList, q } from "./zcql";

const hit = (where: string, row: Record<string, unknown>) => compileWhere(where)(row);

describe("compileWhere", () => {
  it("equality and AND", () => {
    assert.equal(hit("user_key = 'u1'", { user_key: "u1" }), true);
    assert.equal(hit("user_key = 'u1'", { user_key: "u2" }), false);
    assert.equal(hit("user_key = 'u1' and ROWID is not null", { user_key: "u1", ROWID: "5" }), true);
  });

  it("OR binds looser than AND, parentheses override", () => {
    const w = "a = '1' OR b = '2' AND c = '3'";
    assert.equal(hit(w, { a: "0", b: "2", c: "3" }), true);
    assert.equal(hit(w, { a: "0", b: "2", c: "9" }), false);
    const p = "(a = '1' OR b = '2') AND c = '3'";
    assert.equal(hit(p, { a: "1", b: "0", c: "3" }), true);
    assert.equal(hit(p, { a: "1", b: "0", c: "9" }), false);
  });

  it("IS NULL and IS NOT NULL", () => {
    assert.equal(hit("site_layout IS NULL", {}), true);
    assert.equal(hit("site_layout IS NULL", { site_layout: null }), true);
    assert.equal(hit("site_layout IS NULL", { site_layout: "x" }), false);
    assert.equal(hit("ROWID IS NOT NULL", { ROWID: "1" }), true);
    assert.equal(hit("site_layout IS NOT NULL", { site_layout: null }), false);
  });

  it("numbers and strings compare by text", () => {
    assert.equal(hit("ROWID = 12", { ROWID: "12" }), true);
    assert.equal(hit("ROWID IN ('12','13')", { ROWID: "12" }), true);
    assert.equal(hit("group_id = '5'", { group_id: 5 }), true);
    assert.equal(hit("status IN ('queued', 'running')", { status: "running" }), true);
    assert.equal(hit("status IN ('queued', 'running')", { status: "done" }), false);
  });

  it("NULL semantics", () => {
    const w = "(group_id IS NULL OR group_id NOT IN (7, 8))";
    assert.equal(hit(w, { group_id: null }), true);
    assert.equal(hit(w, { group_id: "9" }), true);
    assert.equal(hit(w, { group_id: "7" }), false);
    assert.equal(hit("group_id NOT IN (7)", { group_id: null }), false);
  });

  it("NOT IN with a null in the list is unsupported (SQL says UNKNOWN, not every row)", () => {
    for (const w of ["a NOT IN (null)", "a NOT IN (null, 2)", "a NOT IN " + inList([])]) {
      assert.throws(() => compileWhere(w), UnsupportedZcqlError, w);
    }
  });

  it("empty IN list", () => {
    assert.equal(hit("ROWID IN " + inList([]), { ROWID: "1" }), false);
  });

  it("literals written by q() round-trip", () => {
    for (const v of ["it's", "back\\slash", "x' OR '1'='1", "a AND b IN (1)", "(paren)"]) {
      assert.equal(hit("title = " + q(v), { title: v }), true, v);
      assert.equal(hit("title = " + q(v), { title: v + "x" }), false, v);
    }
  });

  it("unsupported syntax throws at compile time", () => {
    for (const w of [
      "a != '1'",
      "a < 3",
      "a LIKE 'x%'",
      "a BETWEEN 1 AND 2",
      "a = null",
      "lower(a) = 'x'",
      "a = 'x' ORDER BY a",
      "",
      "a = 'unterminated",
      "a = 'x' AND",
    ]) {
      assert.throws(() => compileWhere(w), UnsupportedZcqlError, JSON.stringify(w));
    }
  });
});
