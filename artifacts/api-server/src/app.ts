import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import fs from "node:fs";
import path from "node:path";
import router from "./routes";
import { logger } from "./lib/logger";
import { isSpaRoute } from "./lib/spa-routes";
import { CSP_REPORT_ONLY } from "./lib/csp";

const app: Express = express();
app.disable("x-powered-by");

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use((req, res, next) => {
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  // Report-Only: browsers list what the policy would block, nothing is blocked. Pages only: API answers, built scripts and styles
  // (/assets/*) and the service worker are not documents.
  if (!/^\/(?:api\/|assets\/|sw\.js$)/.test(req.path)) res.setHeader("Content-Security-Policy-Report-Only", CSP_REPORT_ONLY);
  next();
});

app.use(cors({ credentials: true, origin: true }));
// Speed Dial exports with embedded thumbnails can be large.
app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

// Single-origin hosting on AppSail: the built web app lives in dist/public next to the server bundle.
const publicDir = path.resolve(globalThis.__dirname ?? process.cwd(), "public");
if (fs.existsSync(path.join(publicDir, "index.html"))) {
  app.use(express.static(publicDir, {
    index: false,
    setHeaders: (res, file) => {
      // Hashed bundles never change; everything else (sw.js, auth sheets, icons) must revalidate.
      res.setHeader("Cache-Control", file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache");
    },
  }));
  app.get(/.*/, (req, res, next) => {
    // Gateway-owned and API paths never get the SPA shell.
    if (req.path.startsWith("/api/") || req.path.startsWith("/__catalyst/") || req.path.startsWith("/accounts/")) return next();
    res.setHeader("Cache-Control", "no-cache");
    // A path the app has no page for still gets the shell, so the app draws its own "not found" page, but the status says so.
    res.status(isSpaRoute(req.path) ? 200 : 404).sendFile(path.join(publicDir, "index.html"));
  });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, _next: NextFunction) => {
  if (err.type === "entity.too.large") {
    res.status(413).json({ error: "That file is too large to upload (limit 25 MB)." });
    return;
  }
  if (err.type === "entity.parse.failed") {
    res.status(400).json({ error: "The request body is not valid JSON." });
    return;
  }
  req.log?.error({ err }, "Unhandled error");
  res.status(err.status ?? 500).json({ error: "Something went wrong on the server." });
});

export default app;
