import { Router, type IRouter, type NextFunction, type Request, type Response } from "express";
import healthRouter from "./health";
import publicRouter from "./public";
import { invitesRouter, meRouter, publicInviteRouter } from "./me";
import vaultRouter from "./vault";
import groupsRouter from "./groups";
import workspacesRouter from "./workspaces";
import dialsRouter from "./dials";
import libraryRouter from "./library";
import collectionsRouter from "./collections";
import linkHealthRouter from "./linkHealth";
import restoreRouter from "./restore";
import settingsRouter from "./settings";
import aiRouter from "./ai";
import { requireActive, requireUser } from "../middlewares/auth";
import { maybeAutoSnapshot } from "../lib/snapshot";

const router: IRouter = Router();

// 1. Public
router.use(healthRouter);
router.use(publicRouter);
router.use(publicInviteRouter);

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
router.use(collectionsRouter);
router.use(linkHealthRouter);
router.use(restoreRouter);
router.use(settingsRouter);
router.use(aiRouter);

router.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

export default router;
