import app from "./app";
import { logger } from "./lib/logger";
import { closeInterruptedJobs } from "./lib/jobs";
import { resumePendingEnrichment } from "./lib/enrich";
import { backfillSearchIndex } from "./lib/searchIndex";

const rawPort = process.env["API_PORT"] ?? process.env["PORT"];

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
  void (async () => {
    try {
      await closeInterruptedJobs();
      await resumePendingEnrichment();
      await backfillSearchIndex();
    } catch (err) {
      logger.error({ err }, "Startup recovery failed");
    }
  })();
});
