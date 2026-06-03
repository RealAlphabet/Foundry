import type { Request, RequestHandler } from "express";

export interface HttpSubjectRef {
  type: string;
  id: string;
}

export interface HttpSubjectContext {
  subject: HttpSubjectRef;
  actor?: HttpSubjectRef;
  actorId?: string;
  sessionId?: string;
  subjectKey?: string;
  metadata?: Record<string, unknown>;
}

export type HttpAuthGuard = RequestHandler;
export type HttpSubjectResolver = (req: Request) => HttpSubjectContext;

export interface FoundryHttpRuntime {
  authGuard?: HttpAuthGuard;
  subjectResolver?: HttpSubjectResolver;
}

export function userSubject(id: string): HttpSubjectRef {
  return { type: "user", id };
}

export function requireHttpSubject(req: Request, resolver: HttpSubjectResolver): HttpSubjectContext {
  const context = resolver(req);
  if (!context.subject?.type || !context.subject.id) {
    throw new Error("HTTP subject resolver returned an invalid subject");
  }
  return {
    ...context,
    actor: context.actor ?? context.subject,
    actorId: context.actorId ?? context.actor?.id ?? context.subject.id,
    subjectKey: context.subjectKey ?? `${context.subject.type}:${context.subject.id}`
  };
}
