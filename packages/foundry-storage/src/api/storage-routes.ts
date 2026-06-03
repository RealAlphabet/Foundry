import { Router, type RequestHandler } from "express";
import {
  createHttpActionContext,
  optionalInteger,
  optionalRecord,
  optionalString,
  paginationFromQuery,
  requireHttpSubject,
  requiredString,
  routeParam,
  sendActionResult,
  type ActionRunner,
  type HttpSubjectResolver
} from "foundation-core";
import type { StorageServices } from "../core/services.js";

export interface StorageApiOptions {
  authGuard: RequestHandler;
  subjectResolver: HttpSubjectResolver;
  actions: ActionRunner;
  services: StorageServices;
}

export function createStorageRoutes(options: StorageApiOptions): Router {
  const router = Router();
  const auth = options.authGuard;

  router.post("/uploads", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const result = await options.actions.run(
        "storage.object.create_upload",
        actionContext(req, "storage.bucket", optionalString(req.body.bucketId) ?? optionalString(req.body.bucketKey), current, {
          bucketId: optionalString(req.body.bucketId),
          bucketKey: optionalString(req.body.bucketKey),
          objectKey: requiredString(req.body.objectKey, "objectKey"),
          size: optionalInteger(req.body.size),
          contentType: optionalString(req.body.contentType)
        }),
        () =>
          options.services.objects.createUpload(current.subject, {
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
      const current = subject(req);
      const result = await options.actions.run(
        "storage.object.complete_upload",
        actionContext(req, "storage.upload_session", routeParam(req.params.id), current, {
          uploadSessionId: routeParam(req.params.id),
          size: optionalInteger(req.body.size),
          contentType: optionalString(req.body.contentType)
        }),
        () =>
          options.services.objects.completeUpload(current.subject, {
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
      const current = subject(req);
      const result = await options.actions.run(
        "storage.object.list",
        actionContext(req, "storage.object", undefined, current, paginationFromQuery(req.query)),
        () => options.services.objects.list(current.subject, paginationFromQuery(req.query)),
        { transaction: "none" }
      );
      sendActionResult(res, result);
    } catch (error) {
      next(error);
    }
  });

  router.get("/objects/:id/download", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const result = await options.actions.run(
        "storage.object.download",
        actionContext(req, "storage.object", routeParam(req.params.id), current, {
          objectId: routeParam(req.params.id)
        }),
        () => options.services.objects.download(current.subject, routeParam(req.params.id)),
        { transaction: "none" }
      );
      sendActionResult(res, result);
    } catch (error) {
      next(error);
    }
  });

  router.delete("/objects/:id", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const result = await options.actions.run(
        "storage.object.delete",
        actionContext(req, "storage.object", routeParam(req.params.id), current, {
          objectId: routeParam(req.params.id)
        }),
        () => options.services.objects.delete(current.subject, routeParam(req.params.id))
      );
      sendActionResult(res, result);
    } catch (error) {
      next(error);
    }
  });

  return router;

  function subject(req: Parameters<HttpSubjectResolver>[0]) {
    return requireHttpSubject(req, options.subjectResolver);
  }
}

function actionContext(
  req: Parameters<HttpSubjectResolver>[0],
  targetType: string,
  targetId: string | undefined,
  subject: ReturnType<typeof requireHttpSubject>,
  metadata: Record<string, unknown> = {}
) {
  return createHttpActionContext({
    req,
    subject,
    target: { type: targetType, id: targetId },
    metadata
  });
}
