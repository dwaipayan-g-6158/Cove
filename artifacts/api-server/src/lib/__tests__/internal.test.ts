import { test } from "node:test";
import assert from "node:assert/strict";
import { cronKeyOk, staleDialIds } from "../../routes/internal";

test("cron key is refused when unset, missing or wrong", () => {
  assert.equal(cronKeyOk("abc", undefined), false);
  assert.equal(cronKeyOk(undefined, "abc"), false);
  assert.equal(cronKeyOk("abd", "abc"), false);
  assert.equal(cronKeyOk("abcd", "abc"), false);
  assert.equal(cronKeyOk("abc", "abc"), true);
});

test("stale links: unchecked and week-old first, fresh ones skipped", () => {
  const now = Date.parse("2026-03-10T00:00:00Z");
  const ids = staleDialIds(
    [
      { id: "fresh", health_checked_at: "2026-03-09T00:00:00Z" },
      { id: "old", health_checked_at: "2026-02-01T00:00:00Z" },
      { id: "never", health_checked_at: null },
    ],
    now,
  );
  assert.deepEqual(ids, ["never", "old"]);
  assert.deepEqual(staleDialIds([{ id: "a" }, { id: "b" }], now, 1), ["a"]);
});
