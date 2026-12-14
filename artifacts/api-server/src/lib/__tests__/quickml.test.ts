import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPrompt, dailyLimit, quickmlConfigured, takeQuota } from "../quickml";

test("quickml is unconfigured without an endpoint key", () => {
  const saved = process.env.QUICKML_ENDPOINT_KEY;
  delete process.env.QUICKML_ENDPOINT_KEY;
  assert.equal(quickmlConfigured(), false);
  if (saved !== undefined) process.env.QUICKML_ENDPOINT_KEY = saved;
});

test("prompt folds system text and turns in order", () => {
  const p = buildPrompt("SYS", [
    { role: "user", content: "hi" },
    { role: "assistant", content: "hello" },
    { role: "user", content: "find docs" },
  ]);
  assert.ok(p.startsWith("SYS"));
  assert.ok(p.indexOf("User: hi") < p.indexOf("Assistant: hello"));
  assert.ok(p.indexOf("Assistant: hello") < p.indexOf("User: find docs"));
  assert.ok(p.trimEnd().endsWith("Assistant:"));
});

test("daily quota stops at the limit and resets the next day", () => {
  process.env.QUICKML_DAILY_LIMIT = "2";
  assert.equal(dailyLimit(), 2);
  const day = new Date("2026-01-01T10:00:00Z");
  assert.equal(takeQuota("u-quota", day), true);
  assert.equal(takeQuota("u-quota", day), true);
  assert.equal(takeQuota("u-quota", day), false);
  assert.equal(takeQuota("u-other", day), true);
  assert.equal(takeQuota("u-quota", new Date("2026-01-02T10:00:00Z")), true);
  delete process.env.QUICKML_DAILY_LIMIT;
});
