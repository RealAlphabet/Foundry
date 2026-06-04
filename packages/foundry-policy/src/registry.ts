import type {
  PolicyContext,
  PolicyDecision,
  PolicyDefinition,
  PolicyEngine,
  PolicyEvaluation,
  PolicyEvaluationResult,
  PolicyRef,
  PolicySet
} from "./types.js";

export class PolicyRegistry<TContext extends PolicyContext = PolicyContext> implements PolicyEngine<TContext> {
  private readonly policies = new Map<string, PolicyDefinition<TContext, unknown>>();

  constructor(definitions: Array<PolicyDefinition<TContext, unknown>> = []) {
    for (const definition of definitions) {
      this.register(definition);
    }
  }

  register<TConfig>(definition: PolicyDefinition<TContext, TConfig>): void {
    if (this.policies.has(definition.name)) {
      throw new PolicyRegistryError(`Policy already registered: ${definition.name}`, "policy_already_registered");
    }
    this.policies.set(definition.name, definition as PolicyDefinition<TContext, unknown>);
  }

  has(name: string): boolean {
    return this.policies.has(name);
  }

  async evaluate(set: PolicySet | undefined, context: TContext): Promise<PolicyEvaluationResult> {
    const refs = set?.refs ?? [];
    if (refs.length === 0) {
      return { allowed: true, evaluations: [] };
    }

    const mode = set?.mode ?? "all";
    const requiredRefs = refs.filter((ref) => (ref.mode ?? "required") === "required");
    const evaluations: PolicyEvaluation[] = [];
    let anyRequiredAllowed = false;
    let firstRequiredDenial: Extract<PolicyEvaluationResult, { allowed: false }> | undefined;
    let firstRequiredChallenge: Extract<PolicyEvaluationResult, { challenge: true }> | undefined;

    for (const ref of refs) {
      const decision = await this.evaluateRef(ref, context);
      evaluations.push({ ref, decision });

      if ((ref.mode ?? "required") === "advisory") {
        continue;
      }

      if (decision.effect === "allow") {
        anyRequiredAllowed = true;
        continue;
      }

      if (decision.effect === "challenge") {
        firstRequiredChallenge ??= {
          challenge: true,
          policyName: ref.name,
          challengeDefinition: decision.challenge,
          challengeDefinitions: normalizePolicyChallenges(decision),
          flowId: decision.flowId,
          expiresAt: decision.expiresAt,
          evaluations
        };
        if (mode === "all") {
          return firstRequiredChallenge;
        }
        continue;
      }

      firstRequiredDenial ??= {
        allowed: false,
        policyName: ref.name,
        reason: decision.reason,
        message: decision.message,
        publicMessage: decision.publicMessage,
        retryAfterSeconds: decision.retryAfterSeconds,
        evaluations
      };

      if (mode === "all") {
        return firstRequiredDenial;
      }
    }

    if (mode === "any" && requiredRefs.length > 0 && !anyRequiredAllowed) {
      return firstRequiredChallenge ?? firstRequiredDenial ?? {
        allowed: false,
        policyName: requiredRefs[0]!.name,
        reason: "policy_denied",
        evaluations
      };
    }

    return { allowed: true, evaluations };
  }

  private async evaluateRef(ref: PolicyRef, context: TContext): Promise<PolicyDecision> {
    const policy = this.policies.get(ref.name);
    if (!policy) {
      return {
        effect: "deny",
        reason: "policy_not_registered",
        metadata: { policyName: ref.name }
      };
    }

    let config: unknown;
    try {
      config = policy.validateConfig ? policy.validateConfig(ref.config) : ref.config;
    } catch (error) {
      return {
        effect: "deny",
        reason: "policy_invalid_config",
        metadata: {
          policyName: ref.name,
          error: error instanceof Error ? error.message : String(error)
        }
      };
    }

    try {
      return await policy.evaluate(context, config);
    } catch (error) {
      return {
        effect: "deny",
        reason: "policy_error",
        metadata: {
          policyName: ref.name,
          error: error instanceof Error ? error.message : String(error)
        }
      };
    }
  }
}

function normalizePolicyChallenges(decision: Extract<PolicyDecision, { effect: "challenge" }>) {
  return decision.challenges ?? (decision.challenge ? [decision.challenge] : []);
}

export class PolicyRegistryError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
  }
}
