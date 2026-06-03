import { Router, type Request, type RequestHandler } from "express";
import { requireAuth, type AuthenticationService } from "foundry-auth";
import {
  DomainError,
  type ActionInterruption,
  type ActionRunner
} from "foundation-core";
import type { StorageServices } from "../core/services.js";
import type { StorageBucketUploadPolicy, SubjectReference } from "../core/types.js";

export interface StorageApiOptions {
  auth: AuthenticationService;
  actions: ActionRunner;
  services: StorageServices;
}

export interface StorageAdminApiOptions extends StorageApiOptions {
  adminAuthorize: RequestHandler;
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

export function createStorageAdminRoutes(options: StorageAdminApiOptions): Router {
  const router = Router();
  const auth = requireAuth(options.auth);
  router.use(auth, options.adminAuthorize);

  router.post("/buckets", async (req, res, next) => {
    try {
      const subject = userSubject(req.user!.id);
      const result = await options.actions.run(
        "storage.bucket.create",
        actionContext(req, "storage.bucket", optionalString(req.body.key), subject, {
          key: requiredString(req.body.key, "key"),
          owner: optionalSubject(req.body.owner),
          visibility: optionalVisibility(req.body.visibility)
        }),
        () =>
          options.services.buckets.create({
            key: requiredString(req.body.key, "key"),
            owner: optionalSubject(req.body.owner),
            visibility: optionalVisibility(req.body.visibility),
            uploadPolicy: optionalUploadPolicy(req.body.uploadPolicy),
            metadata: optionalRecord(req.body.metadata)
          })
      );
      sendActionResult(res, result, 201);
    } catch (error) {
      next(error);
    }
  });

  router.get("/buckets", async (_req, res, next) => {
    try {
      res.json({ buckets: await options.services.buckets.list() });
    } catch (error) {
      next(error);
    }
  });

  router.get("/diagnostics", async (_req, res, next) => {
    try {
      res.json({ diagnostics: await options.services.diagnostics.snapshot() });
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

function optionalSubject(value: unknown): SubjectReference | undefined {
  if (value === undefined || value === null) return undefined;
  const record = optionalRecord(value)!;
  if (typeof record.type !== "string" || typeof record.id !== "string") {
    throw new DomainError("Invalid subject reference", "validation_error", 400);
  }
  return { type: record.type, id: record.id };
}

function optionalUploadPolicy(value: unknown): StorageBucketUploadPolicy | undefined {
  const record = optionalRecord(value);
  if (!record) return undefined;
  const maxSizeBytes = optionalInteger(record.maxSizeBytes);
  const sessionTtlMs = optionalInteger(record.sessionTtlMs);
  const allowedContentTypes = record.allowedContentTypes;
  if (allowedContentTypes !== undefined && (!Array.isArray(allowedContentTypes) || !allowedContentTypes.every((item) => typeof item === "string"))) {
    throw new DomainError("Invalid upload policy content types", "validation_error", 400);
  }
  return {
    maxSizeBytes,
    sessionTtlMs,
    allowedContentTypes: allowedContentTypes as string[] | undefined
  };
}

function optionalVisibility(value: unknown): "private" | "public" | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value !== "private" && value !== "public") {
    throw new DomainError("Invalid bucket visibility", "validation_error", 400);
  }
  return value;
}

function paginationFromQuery(query: Record<string, unknown>): { limit?: number; cursor?: string } {
  return {
    limit: optionalInteger(query.limit),
    cursor: optionalString(query.cursor)
  };
}
