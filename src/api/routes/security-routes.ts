import { Router } from "express";
import { SecurityController } from "../controllers/index.js";
import { requireAuth } from "../middlewares/index.js";
import type { ApiDependencies } from "./types.js";

export function createSecurityRoutes(deps: ApiDependencies): Router {
  const router = Router();
  const authenticated = requireAuth(deps.auth);
  const controller = new SecurityController(deps.totp, deps.backupCodes, deps.passkeys);

  router.get("/totp", authenticated, controller.totpStatus);
  router.get("/backup-codes", authenticated, controller.backupCodeMetadata);
  router.post("/backup-codes/regenerate", authenticated, controller.regenerateBackupCodes);
  router.get("/passkeys", authenticated, controller.listPasskeys);
  router.post("/passkeys", authenticated, controller.registerPasskey);
  router.delete("/passkeys/:id", authenticated, controller.deletePasskey);

  return router;
}
