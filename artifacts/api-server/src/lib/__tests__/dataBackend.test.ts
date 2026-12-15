import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveDataBackend } from "../data-backend";

describe("resolveDataBackend", () => {
  it("defaults to Catalyst", () => {
    assert.equal(resolveDataBackend({}), "catalyst");
    assert.equal(resolveDataBackend({ COVE_DATA: "" }), "catalyst");
    assert.equal(resolveDataBackend({ COVE_DATA: "catalyst" }), "catalyst");
    assert.equal(resolveDataBackend({ COVE_DATA: "", AUTH_MODE: "dev" }), "catalyst");
  });

  it("selects memory only with the dev login", () => {
    assert.equal(resolveDataBackend({ COVE_DATA: "memory", AUTH_MODE: "dev" }), "memory");
  });

  it("refuses memory without AUTH_MODE=dev", () => {
    assert.throws(() => resolveDataBackend({ COVE_DATA: "memory" }), /AUTH_MODE=dev/);
    assert.throws(() => resolveDataBackend({ COVE_DATA: "memory", AUTH_MODE: "prod" }), /AUTH_MODE=dev/);
  });

  it("refuses memory in production, even with the dev login", () => {
    assert.throws(() => resolveDataBackend({ COVE_DATA: "memory", AUTH_MODE: "dev", NODE_ENV: "production" }), /production/);
  });

  it("refuses a value it does not know", () => {
    assert.throws(() => resolveDataBackend({ COVE_DATA: "memroy" }), /Unknown COVE_DATA/);
  });
});
