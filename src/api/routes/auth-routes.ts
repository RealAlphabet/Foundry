import { Router } from "express";
import { AuthController } from "../controllers/index.js";
import { requireAuth } from "../middlewares/index.js";
import type { ApiDependencies } from "./types.js";

export function createAuthRoutes(deps: ApiDependencies): Router {
  const router = Router();
  const controller = new AuthController(deps.auth);
  const authenticated = requireAuth(deps.auth);

  router.post("/register", controller.register);
  router.post("/login", controller.login);
  router.post("/challenges/:flowId/complete", controller.completeChallenge);
  router.post("/logout", authenticated, controller.logout);
  router.get("/me", authenticated, controller.me);

  return router;
}
