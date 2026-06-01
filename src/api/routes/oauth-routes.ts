import { Router } from "express";
import { OAuthController } from "../controllers/index.js";
import { requireAuth } from "../middlewares/index.js";
import type { ApiDependencies } from "./types.js";

export function createOAuthRoutes(deps: ApiDependencies): Router {
  const router = Router();
  const controller = new OAuthController(deps.oauth);
  const authenticated = requireAuth(deps.auth);

  router.get("/connections", authenticated, controller.list);
  router.delete("/connections/:id", authenticated, controller.disconnect);
  router.get("/:provider/authorize", authenticated, controller.authorize);
  router.post("/:provider/callback", authenticated, controller.complete);

  return router;
}
