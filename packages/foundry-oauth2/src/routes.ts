import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import {
  createAnonymousHttpActionContext,
  createHttpActionContext,
  requireHttpSubject,
  sendActionInterruption,
  type ActionRunner,
  type HttpSubjectResolver
} from "foundation-core";
import { oauth2ActionNames, type OAuth2ActionName } from "./actions.js";
import type { OAuthService } from "./core/index.js";

export interface OAuth2RoutesOptions {
  authGuard: RequestHandler;
  subjectResolver: HttpSubjectResolver;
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
  const authenticated = options.authGuard;

  router.get("/connections", authenticated, async (req, res, next) => {
    try {
      const current = subject(req);
      const result = await options.actions.run(
        oauth2ActionNames.connectionUse,
        actionContext(req, oauth2ActionNames.connectionUse, current, { type: "oauth2.connections" }),
        () => options.oauth.connections.list(current.subject)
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
      const current = subject(req);
      const result = await options.actions.run(
        oauth2ActionNames.connectionDisconnect,
        actionContext(req, oauth2ActionNames.connectionDisconnect, current, { type: "oauth2.connection", id: connectionId }),
        () => options.oauth.connections.disconnect(current.subject, connectionId)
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
      const current = subject(req);
      const result = await options.actions.run(
        oauth2ActionNames.connectionStartLink,
        actionContext(
          req,
          oauth2ActionNames.connectionStartLink,
          current,
          { type: "oauth2.provider", id: providerKey },
          { providerKey }
        ),
        () => options.oauth.startAuthorization({
            providerKey,
            kind: "link",
            redirectUri: query.redirectUri,
            scopes: parseScopes(query.scopes),
            actorId: current.subject.id,
            subjectKey: current.subjectKey ?? `${current.subject.type}:${current.subject.id}`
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
        anonymousActionContext(req, oauth2ActionNames.loginStart, { type: "oauth2.provider", id: providerKey }, { providerKey }),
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
        anonymousActionContext(req, oauth2ActionNames.loginComplete, { type: "oauth2.provider", id: providerKey }, { providerKey }),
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
      const current = subject(req);
      const result = await options.actions.run(
        oauth2ActionNames.connectionCompleteLink,
        actionContext(
          req,
          oauth2ActionNames.connectionCompleteLink,
          current,
          { type: "oauth2.provider", id: providerKey },
          { providerKey }
        ),
        () =>
          options.oauth.completeLinkFlow({
            actorId: current.subject.id,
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

  function subject(req: Request) {
    return requireHttpSubject(req, options.subjectResolver);
  }
}

function anonymousActionContext(
  req: Request,
  action: OAuth2ActionName,
  target: Parameters<typeof createAnonymousHttpActionContext>[0]["target"],
  metadata: Record<string, unknown> = {}
){
  return createAnonymousHttpActionContext({
    req,
    action,
    subjectKey: `${action}:ip:${req.ip}`,
    target,
    metadata
  });
}

function parseScopes(value: string | string[] | undefined): string[] | undefined {
  if (!value) return undefined;
  return Array.isArray(value) ? value : value.split(" ").filter(Boolean);
}

function actionContext(
  req: Request,
  action: OAuth2ActionName,
  subject: ReturnType<typeof requireHttpSubject>,
  target: Parameters<typeof createHttpActionContext>[0]["target"],
  metadata: Record<string, unknown> = {}
){
  return createHttpActionContext({
    req,
    action,
    subject,
    target,
    metadata
  });
}

function routeParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Missing route parameter: ${name}`);
  }
  return value;
}
