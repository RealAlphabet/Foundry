import {
  definePolicy,
  PolicyRegistry,
  type PolicyDecision,
  type PolicyEvaluationResult,
  type PolicyDefinition
} from "foundry-policy";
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
  const declared = definePolicy<TConfig, BusinessPolicyRuntimeContext>(name, {
    validateConfig: definition.validateConfig,
    async evaluate(ctx, config) {
      return toGenericPolicyDecision(await definition.evaluate(ctx, config));
    }
  });
  return {
    name: declared.name,
    validateConfig: definition.validateConfig,
    evaluate: definition.evaluate
  };
}

export class BusinessPolicyRegistry {
  private readonly registry = new PolicyRegistry<BusinessPolicyRuntimeContext>();

  register<TConfig>(definition: BusinessPolicyDefinition<TConfig>): void {
    this.registry.register(toGenericPolicyDefinition(definition));
  }

  has(name: string): boolean {
    return this.registry.has(name);
  }

  async evaluate(set: BusinessPolicySet | undefined, ctx: BusinessPolicyContext): Promise<BusinessPolicyEvaluationResult> {
    return fromGenericEvaluationResult(
      await this.registry.evaluate(set, {
        ...ctx,
        metadata: ctx.metadata ?? {}
      })
    );
  }
}

type BusinessPolicyRuntimeContext = BusinessPolicyContext & { metadata: Record<string, unknown> };

function toGenericPolicyDefinition<TConfig>(
  definition: BusinessPolicyDefinition<TConfig>
): PolicyDefinition<BusinessPolicyRuntimeContext, TConfig> {
  return {
    name: definition.name,
    validateConfig: definition.validateConfig,
    async evaluate(ctx, config) {
      return toGenericPolicyDecision(await definition.evaluate(ctx, config));
    }
  };
}

function toGenericPolicyDecision(decision: BusinessPolicyDecision): PolicyDecision {
  if (decision.allowed) {
    return {
      effect: "allow",
      metadata: decision.metadata
    };
  }
  return {
    effect: "deny",
    reason: decision.reason,
    publicMessage: decision.publicMessage,
    metadata: decision.metadata
  };
}

function fromGenericEvaluationResult(result: PolicyEvaluationResult): BusinessPolicyEvaluationResult {
  const evaluations = result.evaluations.map((evaluation) => ({
    ref: evaluation.ref as BusinessPolicyRef,
    decision: fromGenericPolicyDecision(evaluation.decision)
  }));

  if ("allowed" in result && result.allowed) {
    return { allowed: true, evaluations };
  }

  if ("challenge" in result) {
    return {
      allowed: false,
      policyName: result.policyName,
      reason: "business_policy_challenge_not_supported",
      publicMessage: "Business policy challenge is not supported in this context",
      evaluations
    };
  }

  return {
    allowed: false,
    policyName: result.policyName,
    reason: toBusinessPolicyReason(result.reason),
    publicMessage: result.publicMessage ?? result.message,
    evaluations
  };
}

function fromGenericPolicyDecision(decision: PolicyDecision): BusinessPolicyDecision {
  if (decision.effect === "allow") {
    return { allowed: true, metadata: decision.metadata };
  }
  if (decision.effect === "challenge") {
    return {
      allowed: false,
      reason: "business_policy_challenge_not_supported",
      publicMessage: "Business policy challenge is not supported in this context",
      metadata: decision.metadata
    };
  }
  return {
    allowed: false,
    reason: toBusinessPolicyReason(decision.reason),
    publicMessage: decision.publicMessage ?? decision.message,
    metadata: decision.metadata
  };
}

function toBusinessPolicyReason(reason: string): string {
  if (reason === "policy_not_registered") return "business_policy_not_registered";
  if (reason === "policy_invalid_config") return "business_policy_invalid_config";
  if (reason === "policy_error") return "business_policy_error";
  if (reason === "policy_denied") return "business_policy_denied";
  return reason;
}
