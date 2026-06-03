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
import type { SubjectReference } from "foundry-governance";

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
  state: z.string().min(1),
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
        () => options.oauth.connections.list(userSubject(req.user!.id))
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
        () => options.oauth.connections.disconnect(userSubject(req.user!.id), connectionId)
      );
      if (sendActionInterruption(res, result)) return;
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  router.get("/:providerKey/authorize", authenticated, async (req, res, next) => {
    try {
      const providerKey = routeParam(req, "providerKey");
      const query = authorizeSchema.parse(req.query);
      const result = await options.actions.run(
        oauth2ActionNames.connectionStartLink,
        actionContext(
          req,
          oauth2ActionNames.connectionStartLink,
          { type: "oauth2.provider", id: providerKey },
          { providerKey }
        ),
        () => options.oauth.startAuthorization({
            providerKey,
            kind: "link",
            redirectUri: query.redirectUri,
            scopes: parseScopes(query.scopes),
            actorId: req.user!.id,
            subjectKey: `user:${req.user!.id}`
        })
      );
      if (sendActionInterruption(res, result)) return;
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.get("/:providerKey/login/authorize", async (req, res, next) => {
    try {
      const providerKey = routeParam(req, "providerKey");
      const query = authorizeSchema.parse(req.query);
      const result = await options.actions.run(
        oauth2ActionNames.loginStart,
        anonymousActionContext(
          req,
          oauth2ActionNames.loginStart,
          { type: "oauth2.provider", id: providerKey },
          { providerKey }
        ),
        () => options.oauth.startAuthorization({
            providerKey,
            kind: "login",
            redirectUri: query.redirectUri,
            scopes: parseScopes(query.scopes),
            subjectKey: `${oauth2ActionNames.loginStart}:ip:${req.ip}`
        })
      );
      if (sendActionInterruption(res, result)) return;
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post("/:providerKey/login/callback", async (req, res, next) => {
    try {
      const providerKey = routeParam(req, "providerKey");
      const body = callbackSchema.parse(req.body);
      const result = await options.actions.run(
        oauth2ActionNames.loginComplete,
        anonymousActionContext(
          req,
          oauth2ActionNames.loginComplete,
          { type: "oauth2.provider", id: providerKey },
          { providerKey }
        ),
        () =>
          options.oauth.completeLoginFlow({
            providerKey,
            code: body.code,
            state: body.state,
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

  router.post("/:providerKey/callback", authenticated, async (req, res, next) => {
    try {
      const providerKey = routeParam(req, "providerKey");
      const body = callbackSchema.parse(req.body);
      const result = await options.actions.run(
        oauth2ActionNames.connectionCompleteLink,
        actionContext(
          req,
          oauth2ActionNames.connectionCompleteLink,
          { type: "oauth2.provider", id: providerKey },
          { providerKey }
        ),
        () =>
          options.oauth.completeLinkFlow({
            actorId: req.user!.id,
            providerKey,
            code: body.code,
            state: body.state,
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

function userSubject(userId: string): SubjectReference {
  return { type: "user", id: userId };
}
