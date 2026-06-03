import { Router, type RequestHandler } from "express";
import { EventController } from "../controllers/event-controller.js";
import type { EventRepository } from "../../core/repositories/index.js";

export interface EventRoutesOptions {
  events: EventRepository;
  guard?: RequestHandler;
}

export function createEventRoutes(options: EventRoutesOptions): Router {
  const router = Router();
  const controller = new EventController(options.events);
  const handlers = options.guard ? [options.guard, controller.list] : [controller.list];

  router.get("/", ...handlers);

  return router;
}
