import { Router } from "express";
import { EventController } from "../controllers/index.js";
import { requireAuth } from "../middlewares/index.js";
import type { ApiDependencies } from "./types.js";

export function createEventRoutes(deps: ApiDependencies): Router {
  const router = Router();
  const controller = new EventController(deps.events);
  const authenticated = requireAuth(deps.auth);

  router.get("/", authenticated, controller.list);

  return router;
}
