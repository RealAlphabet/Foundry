import { randomBytes } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticationService } from "foundry-auth";
import {
  type ActionContext,
  type ActionInterruption,
  type ActionRunner
} from "foundation-core";
import { oauth2ActionNames, type OAuth2ActionName } from "./actions.js";
import type { OAuthService } from "./core/index.js";

export interface OAuth2RoutesOptions {
  auth: AuthenticationService;
  oauth: OAuthService;
  actions: ActionRunner;
}

const authorizeSchema = z.object({
  redirectUri: z.string().url(),
  scopes: z.union([z.string(), z.array(z.string())]).optional()
});

const callbackSchema = z.object({
  code: z.string().min(1),
  redirectUri: z.string().url()
});

export function createOAuth2Routes(options: OAuth2RoutesOptions): Router {
  const router = Router();
  const authenticated = requireAuth(options.auth);

  router.get("/connections", authenticated, async (req, res, next) => {
    try {
      const result = await options.actions.run(
        oauth2ActionNames.connectionUse,
        actionContext(req, oauth2ActionNames.connectionUse, { type: "oauth2.connections" }),
        () => options.oauth.list(req.user!.id)
      );
      if (sendActionInterruption(res, result)) return;
      res.json({ connections: result });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/connections/:id", authenticated, async (req, res, next) => {
    try {
      const connectionId = routeParam(req, "id");
      const result = await options.actions.run(
        oauth2ActionNames.connectionDisconnect,
        actionContext(req, oauth2ActionNames.connectionDisconnect, { type: "oauth2.connection", id: connectionId }),
        () => options.oauth.disconnect(req.user!.id, connectionId)
      );
      if (sendActionInterruption(res, result)) return;
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  router.get("/:provider/authorize", authenticated, async (req, res, next) => {
    try {
      const provider = routeParam(req, "provider");
      const query = authorizeSchema.parse(req.query);
      const state = randomBytes(16).toString("base64url");
      const result = await options.actions.run(
        oauth2ActionNames.connectionStartLink,
        actionContext(req, oauth2ActionNames.connectionStartLink, { type: "oauth2.provider", id: provider }, { provider }),
        () => ({
          authorizationUrl: options.oauth.getAuthorizationUrl(
            provider,
            query.redirectUri,
            state,
            parseScopes(query.scopes)
          ),
          state
        })
      );
      if (sendActionInterruption(res, result)) return;
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.get("/:provider/login/authorize", async (req, res, next) => {
    try {
      const provider = routeParam(req, "provider");
      const query = authorizeSchema.parse(req.query);
      const state = randomBytes(16).toString("base64url");
      const result = await options.actions.run(
        oauth2ActionNames.loginStart,
        anonymousActionContext(req, oauth2ActionNames.loginStart, { type: "oauth2.provider", id: provider }, { provider }),
        () => ({
          authorizationUrl: options.oauth.getAuthorizationUrl(
            provider,
            query.redirectUri,
            state,
            parseScopes(query.scopes)
          ),
          state
        })
      );
      if (sendActionInterruption(res, result)) return;
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post("/:provider/login/callback", async (req, res, next) => {
    try {
      const provider = routeParam(req, "provider");
      const body = callbackSchema.parse(req.body);
      const result = await options.actions.run(
        oauth2ActionNames.loginComplete,
        anonymousActionContext(req, oauth2ActionNames.loginComplete, { type: "oauth2.provider", id: provider }, { provider }),
        () =>
          options.oauth.completeLogin({
            provider,
            code: body.code,
            redirectUri: body.redirectUri,
            context: {
              ipAddress: req.ip,
              userAgent: req.header("user-agent") ?? undefined
            }
          })
      );
      if (sendActionInterruption(res, result)) return;
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post("/:provider/callback", authenticated, async (req, res, next) => {
    try {
      const provider = routeParam(req, "provider");
      const body = callbackSchema.parse(req.body);
      const result = await options.actions.run(
        oauth2ActionNames.connectionCompleteLink,
        actionContext(req, oauth2ActionNames.connectionCompleteLink, { type: "oauth2.provider", id: provider }, { provider }),
        () =>
          options.oauth.complete({
            actorId: req.user!.id,
            provider,
            code: body.code,
            redirectUri: body.redirectUri
          })
      );
      if (sendActionInterruption(res, result)) return;
      res.status(201).json({ connection: result });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

function anonymousActionContext(
  req: Request,
  action: OAuth2ActionName,
  target: ActionContext["target"],
  metadata: Record<string, unknown> = {}
): ActionContext {
  return {
    action,
    subjectKey: `${action}:ip:${req.ip}`,
    ipAddress: req.ip,
    userAgent: req.header("user-agent") ?? undefined,
    target,
    request: {
      method: req.method,
      path: req.path,
      route: typeof req.route?.path === "string" ? req.route.path : undefined
    },
    metadata
  };
}

function parseScopes(value: string | string[] | undefined): string[] | undefined {
  if (!value) return undefined;
  return Array.isArray(value) ? value : value.split(" ").filter(Boolean);
}

function actionContext(
  req: Request,
  action: OAuth2ActionName,
  target: ActionContext["target"],
  metadata: Record<string, unknown> = {}
): ActionContext {
  return {
    action,
    subject: { type: "user", id: req.user!.id },
    actor: { type: "user", id: req.user!.id },
    actorId: req.user!.id,
    subjectKey: `user:${req.user!.id}`,
    ipAddress: req.ip,
    userAgent: req.header("user-agent") ?? undefined,
    target,
    request: {
      method: req.method,
      path: req.path,
      route: typeof req.route?.path === "string" ? req.route.path : undefined
    },
    metadata: {
      ...metadata,
      userId: req.user!.id,
      sessionId: req.session?.id
    }
  };
}

function sendActionInterruption(res: Response, value: unknown): value is ActionInterruption {
  if (!isActionInterruption(value)) return false;
  if (value.status === "challenge_required") {
    res.status(202).json(value);
    return true;
  }
  res.status(value.reason === "rate_limited" ? 429 : 403).json(value);
  return true;
}

function isActionInterruption(value: unknown): value is ActionInterruption {
  return (
    !!value &&
    typeof value === "object" &&
    "status" in value &&
    (value.status === "blocked" || value.status === "challenge_required")
  );
}

function routeParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Missing route parameter: ${name}`);
  }
  return value;
}
