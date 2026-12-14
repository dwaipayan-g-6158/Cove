import { Router, type IRouter, type NextFunction, type Request, type Response } from "express";
import healthRouter from "./health";
import desktopRouter from "./desktop";
import publicRouter from "./public";
import { authRouter, catalystStatusRouter, invitesRouter, meRouter, publicInviteRouter } from "./me";
import vaultRouter from "./vault";
import groupsRouter from "./groups";
import workspacesRouter from "./workspaces";
import dialsRouter from "./dials";
import libraryRouter from "./library";
import searchRouter from "./search";
import collectionsRouter from "./collections";
import linkHealthRouter from "./linkHealth";
import restoreRouter from "./restore";
import settingsRouter from "./settings";
import aiRouter from "./ai";
import internalRouter from "./internal";
import { runWithStore } from "@workspace/datastore";
import { requireActive, requireUser, sameOrigin, store } from "../middlewares/auth";
import { maybeAutoSnapshot } from "../lib/snapshot";

const router: IRouter = Router();

// 1. Public
router.use(healthRouter);
// Installers are public so the download link works before signing in.
router.use(desktopRouter);
// Always-200 sign-in poll target; must not depend on the Data Store handle.
router.use(catalystStatusRouter);
// Cron webhooks (shared-secret guarded); use the Self Client store, not the request's.
router.use(internalRouter);
// Every request below carries its Data Store / Stratus handle in async context
// (shared groups and thumbnails are public but still read Data Store and Stratus).
router.use((req: Request, _res: Response, next: NextFunction) => runWithStore(store(req), next));
router.use(publicRouter);
router.use(publicInviteRouter);
router.use(sameOrigin);
router.use(authRouter);

// 2. Signed in (activation not required)
router.use(requireUser);
router.use(meRouter);
router.use(vaultRouter);
router.use(invitesRouter);

// 3. Signed in and activated
router.use(requireActive);
// Daily automatic restore point, taken before the first change of the day.
router.use(async (req: Request, _res: Response, next: NextFunction) => {
  if (req.method !== "GET" && !req.path.endsWith("/visit")) await maybeAutoSnapshot(req.coveUser!.id);
  next();
});
router.use(workspacesRouter);
router.use(groupsRouter);
router.use(dialsRouter);
router.use(libraryRouter);
router.use(searchRouter);
router.use(collectionsRouter);
router.use(linkHealthRouter);
router.use(restoreRouter);
router.use(settingsRouter);
router.use(aiRouter);

router.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

export default router;
