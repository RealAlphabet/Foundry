import type { BusinessRepositories } from "./repositories.js";
import type { BusinessId, BusinessPolicyRef, BusinessPolicySet, Coupon, GiftCard, Plan, Product, SubjectReference } from "./types.js";

export type BusinessPolicyAction =
  | "product.grant"
  | "product.purchase"
  | "plan.subscribe"
  | "coupon.redeem"
  | "gift_card.redeem"
  | "route.access"
  | (string & {});

export interface BusinessRoutePolicyTargetValue {
  id: BusinessId;
  key?: string;
  policies?: BusinessPolicySet;
  metadata?: Record<string, unknown>;
}

export type BusinessPolicyTarget =
  | { type: "product"; value: Product }
  | { type: "plan"; value: Plan }
  | { type: "coupon"; value: Coupon }
  | { type: "gift_card"; value: GiftCard }
  | { type: "route"; value: BusinessRoutePolicyTargetValue };

export interface BusinessPolicyContext {
  action: BusinessPolicyAction;
  subject: SubjectReference;
  target: BusinessPolicyTarget;
  repositories: BusinessRepositories;
  now: Date;
  metadata?: Record<string, unknown>;
}

export type BusinessPolicyDecision =
  | { allowed: true; metadata?: Record<string, unknown> }
  | {
      allowed: false;
      reason: string;
      publicMessage?: string;
      metadata?: Record<string, unknown>;
    };

export interface BusinessPolicyEvaluation {
  ref: BusinessPolicyRef;
  decision: BusinessPolicyDecision;
}

export type BusinessPolicyEvaluationResult =
  | { allowed: true; evaluations: BusinessPolicyEvaluation[] }
  | {
      allowed: false;
      reason: string;
      publicMessage?: string;
      policyName: string;
      evaluations: BusinessPolicyEvaluation[];
    };

export interface BusinessPolicyDefinition<TConfig = unknown> {
  name: string;
  validateConfig?: (config: unknown) => TConfig;
  evaluate: (ctx: BusinessPolicyContext, config: TConfig) => Promise<BusinessPolicyDecision> | BusinessPolicyDecision;
}

export function defineBusinessPolicy<TConfig = unknown>(
  name: string,
  definition: Omit<BusinessPolicyDefinition<TConfig>, "name">
): BusinessPolicyDefinition<TConfig> {
  return { name, ...definition };
}

export class BusinessPolicyRegistry {
  private readonly policies = new Map<string, BusinessPolicyDefinition>();

  register<TConfig>(definition: BusinessPolicyDefinition<TConfig>): void {
    if (this.policies.has(definition.name)) {
      throw new Error(`Business policy already registered: ${definition.name}`);
    }
    this.policies.set(definition.name, definition as BusinessPolicyDefinition);
  }

  has(name: string): boolean {
    return this.policies.has(name);
  }

  async evaluate(set: BusinessPolicySet | undefined, ctx: BusinessPolicyContext): Promise<BusinessPolicyEvaluationResult> {
    const refs = set?.refs ?? [];
    if (refs.length === 0) {
      return { allowed: true, evaluations: [] };
    }

    const mode = set?.mode ?? "all";
    const requiredRefs = refs.filter((ref) => (ref.mode ?? "required") === "required");
    const evaluations: BusinessPolicyEvaluation[] = [];
    let anyRequiredAllowed = false;
    let firstRequiredDenial:
      | {
          policyName: string;
          reason: string;
          publicMessage?: string;
        }
      | undefined;

    for (const ref of refs) {
      const decision = await this.evaluateRef(ref, ctx);
      evaluations.push({ ref, decision });

      if ((ref.mode ?? "required") === "advisory") {
        continue;
      }

      if (decision.allowed) {
        anyRequiredAllowed = true;
        continue;
      }

      firstRequiredDenial ??= {
        policyName: ref.name,
        reason: decision.reason,
        publicMessage: decision.publicMessage
      };

      if (mode === "all") {
        return {
          allowed: false,
          policyName: ref.name,
          reason: decision.reason,
          publicMessage: decision.publicMessage,
          evaluations
        };
      }
    }

    if (mode === "any" && requiredRefs.length > 0 && !anyRequiredAllowed) {
      return {
        allowed: false,
        policyName: firstRequiredDenial?.policyName ?? requiredRefs[0]!.name,
        reason: firstRequiredDenial?.reason ?? "business_policy_denied",
        publicMessage: firstRequiredDenial?.publicMessage,
        evaluations
      };
    }

    return { allowed: true, evaluations };
  }

  private async evaluateRef(ref: BusinessPolicyRef, ctx: BusinessPolicyContext): Promise<BusinessPolicyDecision> {
    const policy = this.policies.get(ref.name);
    if (!policy) {
      return {
        allowed: false,
        reason: "business_policy_not_registered",
        metadata: { policyName: ref.name }
      };
    }

    let config: unknown;
    try {
      config = policy.validateConfig ? policy.validateConfig(ref.config) : ref.config;
    } catch (error) {
      return {
        allowed: false,
        reason: "business_policy_invalid_config",
        metadata: {
          policyName: ref.name,
          error: error instanceof Error ? error.message : String(error)
        }
      };
    }

    try {
      return await policy.evaluate(ctx, config);
    } catch (error) {
      return {
        allowed: false,
        reason: "business_policy_error",
        metadata: {
          policyName: ref.name,
          error: error instanceof Error ? error.message : String(error)
        }
      };
    }
  }
}
