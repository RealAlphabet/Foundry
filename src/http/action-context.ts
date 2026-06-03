import type { Request } from "express";
import type { ActionContext, ActionName } from "../core/actions/index.js";
import type { HttpSubjectContext } from "./subject-context.js";

export interface HttpActionContextInput {
  req: Request;
  action?: ActionName;
  subject?: HttpSubjectContext;
  target?: ActionContext["target"];
  metadata?: Record<string, unknown>;
}

export function createHttpActionContext(input: HttpActionContextInput): ActionContext {
  const requestMetadata = requestContext(input.req);
  const subject = input.subject;
  return {
    action: input.action,
    subject: subject?.subject,
    actor: subject?.actor ?? subject?.subject,
    actorId: subject?.actorId,
    subjectKey: subject?.subjectKey,
    ipAddress: input.req.ip,
    userAgent: input.req.header("user-agent") ?? undefined,
    target: input.target,
    request: requestMetadata,
    metadata: {
      ...subject?.metadata,
      ...input.metadata,
      ...(subject?.sessionId ? { sessionId: subject.sessionId } : {})
    }
  };
}

export function createAnonymousHttpActionContext(input: Omit<HttpActionContextInput, "subject"> & { subjectKey?: string }): ActionContext {
  return {
    action: input.action,
    subjectKey: input.subjectKey ?? `${input.action ?? "anonymous"}:ip:${input.req.ip}`,
    ipAddress: input.req.ip,
    userAgent: input.req.header("user-agent") ?? undefined,
    target: input.target,
    request: requestContext(input.req),
    metadata: input.metadata ?? {}
  };
}

function requestContext(req: Request): NonNullable<ActionContext["request"]> {
  return {
    method: req.method,
    path: req.path,
    route: typeof req.route?.path === "string" ? req.route.path : undefined
  };
}
