import type { PolicyContext, PolicyEvaluationResult, PolicySet } from "foundry-policy";
import type { ActionChallenge, ActionInterruption, NormalizedActionContext } from "./action-types.js";

export function toPolicyContext(context: NormalizedActionContext): PolicyContext {
  return {
    action: context.action,
    subject: context.subject,
    actor: context.actor ?? (context.actorId ? { type: "actor", id: context.actorId } : undefined),
    subjectKey: context.subjectKey,
    actorId: context.actorId,
    target: context.target,
    request: context.request,
    now: context.startedAt,
    metadata: context.metadata
  };
}

export function policyResultToInterruption(result: PolicyEvaluationResult): ActionInterruption | null {
  if ("allowed" in result && result.allowed) {
    return null;
  }
  if ("challenge" in result) {
    return {
      status: "challenge_required",
      flowId: result.flowId,
      challenges: result.challengeDefinitions as ActionChallenge[],
      expiresAt: result.expiresAt
    };
  }
  return {
    status: "blocked",
    reason: result.reason,
    message: result.publicMessage ?? result.message,
    retryAfterSeconds: result.retryAfterSeconds
  };
}

export function mergePolicySets(
  first: PolicySet | undefined,
  second: PolicySet | undefined
): PolicySet | undefined {
  if (!first?.refs.length) return second;
  if (!second?.refs.length) return first;
  return {
    mode: "all",
    refs: [...first.refs, ...second.refs]
  };
}
