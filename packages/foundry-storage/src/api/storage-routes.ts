import { Router, type Request } from "express";
import { requireAuth, type AuthenticationService } from "foundry-auth";
import {
  DomainError,
  type ActionInterruption,
  type ActionRunner
} from "foundation-core";
import type { StorageServices } from "../core/services.js";
import type { SubjectReference } from "../core/types.js";

export interface StorageApiOptions {
  auth: AuthenticationService;
  actions: ActionRunner;
  services: StorageServices;
}

export function createStorageRoutes(options: StorageApiOptions): Router {
  const router = Router();
  const auth = requireAuth(options.auth);

  router.post("/uploads", auth, async (req, res, next) => {
    try {
      const subject = userSubject(req.user!.id);
      const result = await options.actions.run(
        "storage.object.create_upload",
        actionContext(req, "storage.bucket", optionalString(req.body.bucketId) ?? optionalString(req.body.bucketKey), subject, {
          bucketId: optionalString(req.body.bucketId),
          bucketKey: optionalString(req.body.bucketKey),
          objectKey: requiredString(req.body.objectKey, "objectKey"),
          size: optionalInteger(req.body.size),
          contentType: optionalString(req.body.contentType)
        }),
        () =>
          options.services.objects.createUpload(subject, {
            bucketId: optionalString(req.body.bucketId),
            bucketKey: optionalString(req.body.bucketKey),
            objectKey: requiredString(req.body.objectKey, "objectKey"),
            size: optionalInteger(req.body.size),
            contentType: optionalString(req.body.contentType),
            checksum: optionalString(req.body.checksum),
            metadata: optionalRecord(req.body.metadata)
          })
      );
      sendActionResult(res, result, 201);
    } catch (error) {
      next(error);
    }
  });

  router.post("/uploads/:id/complete", auth, async (req, res, next) => {
    try {
      const subject = userSubject(req.user!.id);
      const result = await options.actions.run(
        "storage.object.complete_upload",
        actionContext(req, "storage.upload_session", routeParam(req.params.id), subject, {
          uploadSessionId: routeParam(req.params.id),
          size: optionalInteger(req.body.size),
          contentType: optionalString(req.body.contentType)
        }),
        () =>
          options.services.objects.completeUpload(subject, {
            uploadSessionId: routeParam(req.params.id),
            size: optionalInteger(req.body.size),
            contentType: optionalString(req.body.contentType),
            checksum: optionalString(req.body.checksum)
          })
      );
      sendActionResult(res, result);
    } catch (error) {
      next(error);
    }
  });

  router.get("/objects", auth, async (req, res, next) => {
    try {
      const subject = userSubject(req.user!.id);
      const result = await options.actions.run(
        "storage.object.list",
        actionContext(req, "storage.object", undefined, subject, paginationFromQuery(req.query)),
        () => options.services.objects.list(subject, paginationFromQuery(req.query)),
        { transaction: "none" }
      );
      sendActionResult(res, result);
    } catch (error) {
      next(error);
    }
  });

  router.get("/objects/:id/download", auth, async (req, res, next) => {
    try {
      const subject = userSubject(req.user!.id);
      const result = await options.actions.run(
        "storage.object.download",
        actionContext(req, "storage.object", routeParam(req.params.id), subject, {
          objectId: routeParam(req.params.id)
        }),
        () => options.services.objects.download(subject, routeParam(req.params.id)),
        { transaction: "none" }
      );
      sendActionResult(res, result);
    } catch (error) {
      next(error);
    }
  });

  router.delete("/objects/:id", auth, async (req, res, next) => {
    try {
      const subject = userSubject(req.user!.id);
      const result = await options.actions.run(
        "storage.object.delete",
        actionContext(req, "storage.object", routeParam(req.params.id), subject, {
          objectId: routeParam(req.params.id)
        }),
        () => options.services.objects.delete(subject, routeParam(req.params.id))
      );
      sendActionResult(res, result);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

function sendActionResult<T>(res: { status(code: number): any; json(value: unknown): void }, result: T | ActionInterruption, status = 200): void {
  if (isActionInterruption(result)) {
    if (result.status === "blocked") {
      res.status(403).json({ error: { code: result.reason, message: result.message ?? "Action blocked", retryAfterSeconds: result.retryAfterSeconds } });
      return;
    }
    res.status(401).json({
      status: result.status,
      flowId: result.flowId,
      challenges: result.challenges,
      expiresAt: result.expiresAt
    });
    return;
  }
  res.status(status).json(result);
}

function isActionInterruption(value: unknown): value is ActionInterruption {
  return Boolean(
    value &&
      typeof value === "object" &&
      "status" in value &&
      ((value as { status?: unknown }).status === "blocked" || (value as { status?: unknown }).status === "challenge_required")
  );
}

function actionContext(
  req: Request,
  targetType: string,
  targetId: string | undefined,
  subject: SubjectReference,
  metadata: Record<string, unknown> = {}
) {
  return {
    subject,
    actor: subject,
    actorId: subject.id,
    subjectKey: `${subject.type}:${subject.id}`,
    ipAddress: req.ip,
    userAgent: req.header("user-agent") ?? undefined,
    target: { type: targetType, id: targetId },
    request: {
      method: req.method,
      path: req.path,
      route: typeof req.route?.path === "string" ? req.route.path : undefined
    },
    metadata
  };
}

function userSubject(userId: string): SubjectReference {
  return { type: "user", id: userId };
}

function routeParam(value: string | string[] | undefined): string {
  if (typeof value !== "string" || !value) throw new DomainError("Missing route parameter", "invalid_route_parameter", 400);
  return value;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value) throw new DomainError(`${field} is required`, "validation_error", 400);
  return value;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function optionalInteger(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new DomainError("Expected a positive integer", "validation_error", 400);
  }
  return parsed;
}

function optionalRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new DomainError("Expected an object", "validation_error", 400);
  }
  return value as Record<string, unknown>;
}

function paginationFromQuery(query: Record<string, unknown>): { limit?: number; cursor?: string } {
  return {
    limit: optionalInteger(query.limit),
    cursor: optionalString(query.cursor)
  };
}
