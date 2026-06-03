import type { AclContext, AclDecision, AclResource, AclSubject } from "foundry-acl";
import type { ActionInterruption, NormalizedActionContext } from "./action-types.js";

export function toAclSubject(context: NormalizedActionContext): AclSubject | undefined {
  if (context.subject) return context.subject;
  if (context.actor) return context.actor;
  if (context.actorId) return { type: "actor", id: context.actorId };
  return undefined;
}

export function toAclRequest(context: NormalizedActionContext): AclContext["request"] {
  return {
    method: context.request?.method,
    path: context.request?.path,
    route: context.request?.route,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent
  };
}

export function toAclContext(
  context: NormalizedActionContext,
  subject: AclSubject,
  resource: AclResource
): AclContext {
  return {
    subject,
    action: context.action,
    resource,
    request: toAclRequest(context),
    metadata: context.metadata,
    now: context.startedAt
  };
}

export function aclDecisionToInterruption(decision: AclDecision): ActionInterruption | null {
  if (decision.allowed) return null;
  return {
    status: "blocked",
    reason: decision.reason,
    message: decision.publicMessage
  };
}

