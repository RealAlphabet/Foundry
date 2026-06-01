import { Router } from "express";
import { SessionController } from "../controllers/index.js";
import { requireAuth } from "../middlewares/index.js";
import type { ApiDependencies } from "./types.js";

export function createSessionRoutes(deps: ApiDependencies): Router {
  const router = Router();
  const controller = new SessionController(deps.auth);
  const authenticated = requireAuth(deps.auth);

  router.get("/", authenticated, controller.list);
  router.delete("/:id", authenticated, controller.revoke);

  return router;
}
