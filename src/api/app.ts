import express, { type Express } from "express";
import { errorMiddleware } from "./middlewares/index.js";
import {
  createAuthRoutes,
  createEventRoutes,
  createOAuthRoutes,
  createSecurityRoutes,
  createSessionRoutes,
  createTotpRoutes,
  type ApiDependencies
} from "./routes/index.js";

export function createApp(deps: ApiDependencies): Express {
  const app = express();

  app.use(express.json());
  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.use("/auth", createAuthRoutes(deps));
  app.use("/sessions", createSessionRoutes(deps));
  app.use("/oauth", createOAuthRoutes(deps));
  app.use("/totp", createTotpRoutes(deps));
  app.use("/security", createSecurityRoutes(deps));
  app.use("/events", createEventRoutes(deps));
  app.use(errorMiddleware);

  return app;
}
