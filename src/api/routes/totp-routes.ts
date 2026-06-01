import { Router } from "express";
import { TotpController } from "../controllers/index.js";
import { requireAuth } from "../middlewares/index.js";
import type { ApiDependencies } from "./types.js";

export function createTotpRoutes(deps: ApiDependencies): Router {
  const router = Router();
  const controller = new TotpController(deps.totp);
  const authenticated = requireAuth(deps.auth);

  router.post("/setup", authenticated, controller.setup);
  router.post("/verify", authenticated, controller.verify);
  router.delete("/", authenticated, controller.disable);

  return router;
}
