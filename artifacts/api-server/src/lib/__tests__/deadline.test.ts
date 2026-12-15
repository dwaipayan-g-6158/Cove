import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DeadlineError, withDeadline } from "../deadline";

const later = <T>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));

describe("withDeadline", () => {
  it("resolves with the value when the work finishes in time", async () => {
    let timedOut = false;
    assert.equal(await withDeadline(later(5, "ok"), 200, "step", { onTimeout: () => (timedOut = true) }), "ok");
    assert.equal(timedOut, false);
  });
  it("passes the work's own error through", async () => {
    await assert.rejects(withDeadline(Promise.reject(new Error("boom")), 200, "step"), /boom/);
  });
  it("rejects with a DeadlineError naming the step when the work hangs, and calls onTimeout", async () => {
    let timedOut = 0;
    const p = withDeadline(new Promise<never>(() => undefined), 20, "browser connect", { onTimeout: () => timedOut++ });
    await assert.rejects(p, (err: unknown) => err instanceof DeadlineError && /browser connect/.test(err.message));
    assert.equal(timedOut, 1);
  });
  it("hands a value that arrives after the deadline to onLate for disposal", async () => {
    let late: string | null = null;
    await assert.rejects(withDeadline(later(40, "page"), 10, "new page", { onLate: (v) => (late = v) }), DeadlineError);
    await later(60, null);
    assert.equal(late, "page");
  });
});
