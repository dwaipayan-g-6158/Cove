import app from "./app";
import { logger } from "./lib/logger";
import { closeInterruptedJobs } from "./lib/jobs";
import { resumePendingEnrichment } from "./lib/enrich";
import { backfillSearchIndex } from "./lib/searchIndex";
import { backfillWeakFavicons } from "./lib/favicon";
import { adminStore } from "./lib/catalyst-admin";
import { runWithStore } from "@workspace/datastore";

const rawPort = process.env["X_ZOHO_CATALYST_LISTEN_PORT"] ?? process.env["API_PORT"] ?? process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  // Boot recovery has no request, so it uses the Self Client credentials (skipped when they are absent).
  void (async () => {
    const st = await adminStore();
    if (!st) {
      logger.info("Startup recovery skipped: Self Client credentials not configured");
      return;
    }
    await runWithStore(st, async () => {
      for (const [name, step] of [
        ["close interrupted jobs", closeInterruptedJobs],
        ["resume enrichment", resumePendingEnrichment],
        ["backfill search index", backfillSearchIndex],
        ["backfill weak favicons", backfillWeakFavicons],
      ] as const) {
        try {
          await step();
        } catch (err) {
          logger.error({ err, step: name }, "Startup recovery step failed");
        }
      }
    });
  })();
});
