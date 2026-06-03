import type { FoundryObservability } from "foundry-observability";
import { BusinessError } from "./errors.js";
import type { BusinessPolicyAction, BusinessPolicyTarget, BusinessPolicyRegistry } from "./policies.js";
import type { BusinessRepositories } from "./repositories.js";
import type { SubjectReference } from "./types.js";
import type { BusinessEventPublisher } from "./outbox-services.js";

export async function assertBusinessPolicies(input: {
  action: BusinessPolicyAction;
  subject: SubjectReference;
  target: BusinessPolicyTarget;
  repos: BusinessRepositories;
  policies: BusinessPolicyRegistry;
  events: BusinessEventPublisher;
  observability: FoundryObservability;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const span = input.observability.tracer.startSpan("business.policy.evaluate", {
    action: input.action,
    targetType: input.target.type
  });
  const result = await input.policies.evaluate(input.target.value.policies, {
    action: input.action,
    subject: input.subject,
    target: input.target,
    repositories: input.repos,
    now: new Date(),
    metadata: input.metadata
  });
  span.end();

  if (result.allowed) {
    return;
  }

  input.observability.metrics.increment("foundry.business.policy.denied", 1, {
    action: input.action,
    reason: result.reason
  });
  await input.events.emit(
    "business.policy.denied",
    {
      action: input.action,
      targetType: input.target.type,
      targetId: input.target.value.id,
      policyName: result.policyName,
      reason: result.reason
    },
    input.subject
  );

  throw new BusinessError(result.publicMessage ?? "Business policy denied", result.reason);
}
