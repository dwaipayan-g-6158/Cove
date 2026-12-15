import type { IncomingMessage } from "node:http";
import { CatalystStore, appFor, sharedMemoryStore, type Store } from "@workspace/datastore";
import { logger } from "./logger";

// Which Data Store the API talks to. Catalyst is the only backend in production. COVE_DATA=memory keeps
// everything in process memory for CI and local runs; like the dev login it is refused in production.

export type DataBackend = "catalyst" | "memory";

export function resolveDataBackend(env: Record<string, string | undefined>): DataBackend {
  const v = (env["COVE_DATA"] ?? "").trim();
  if (v === "" || v === "catalyst") return "catalyst";
  if (v !== "memory") throw new Error('Unknown COVE_DATA "' + v + '": use "memory" or leave it unset');
  if (env["NODE_ENV"] === "production") throw new Error("COVE_DATA=memory must not be used with NODE_ENV=production");
  if (env["AUTH_MODE"] !== "dev") throw new Error("COVE_DATA=memory needs AUTH_MODE=dev");
  return "memory";
}

/** Resolved at import, so a bad setting stops the server at boot. */
export const DATA_BACKEND: DataBackend = resolveDataBackend(process.env);
if (DATA_BACKEND === "memory") logger.warn("COVE_DATA=memory: using an in-memory Data Store; everything is lost when the process exits");

/** The Store for one request: the shared in-memory store, or a Catalyst connection scoped to the request. */
export function requestStore(req: IncomingMessage): Store {
  return DATA_BACKEND === "memory" ? sharedMemoryStore() : new CatalystStore(appFor(req));
}
