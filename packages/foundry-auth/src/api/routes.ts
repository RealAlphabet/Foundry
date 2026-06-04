import { Router } from "express";
import type { ActionRunner, EventRepository } from "foundation-core";
import type { AuthenticationService, BackupCodeService, PasskeyService, TotpService } from "../core/index.js";
import {
  AuthController,
  SecurityController,
  SessionController,
  TotpController
} from "./controllers.js";
import { requireAuth } from "./middlewares.js";

export interface AuthApiDependencies {
  auth: AuthenticationService;
  totp: TotpService;
  backupCodes: BackupCodeService;
  passkeys: PasskeyService;
  actions: ActionRunner;
  events: EventRepository;
}

export function createAuthRoutes(deps: AuthApiDependencies): Router {
  const router = Router();
  const controller = new AuthController(deps.auth, deps.actions);
  const authenticated = requireAuth(deps.auth);

  router.post("/register", controller.register);
  router.post("/login", controller.login);
  router.post("/login/passkey/start", controller.startPasskeyLogin);
  router.post("/login/passkey/complete", controller.completePasskeyLogin);
  router.post("/challenges/:flowId/complete", controller.completeChallenge);
  router.post("/logout", authenticated, controller.logout);
  router.get("/me", authenticated, controller.me);

  return router;
}

export function createSessionRoutes(deps: AuthApiDependencies): Router {
  const router = Router();
  const controller = new SessionController(deps.auth, deps.actions);
  const authenticated = requireAuth(deps.auth);

  router.get("/", authenticated, controller.list);
  router.delete("/:id", authenticated, controller.revoke);

  return router;
}

export function createTotpRoutes(deps: AuthApiDependencies): Router {
  const router = Router();
  const controller = new TotpController(deps.totp, deps.actions);
  const authenticated = requireAuth(deps.auth);

  router.post("/setup", authenticated, controller.setup);
  router.post("/verify", authenticated, controller.verify);
  router.delete("/", authenticated, controller.disable);

  return router;
}

export function createSecurityRoutes(deps: AuthApiDependencies): Router {
  const router = Router();
  const authenticated = requireAuth(deps.auth);
  const controller = new SecurityController(deps.totp, deps.backupCodes, deps.passkeys, deps.actions);

  router.get("/totp", authenticated, controller.totpStatus);
  router.get("/backup-codes", authenticated, controller.backupCodeMetadata);
  router.post("/backup-codes/regenerate", authenticated, controller.regenerateBackupCodes);
  router.get("/passkeys", authenticated, controller.listPasskeys);
  router.post("/passkeys", authenticated, controller.registerPasskey);
  router.delete("/passkeys/:id", authenticated, controller.deletePasskey);

  return router;
}
