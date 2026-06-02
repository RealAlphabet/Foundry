import { defineBusinessPolicy, type BusinessPolicyContext, type BusinessPolicyDefinition } from "./policies.js";
import type { BusinessId } from "./types.js";

type EntitlementConfig = { key: string };
type PlanGroupConfig = { groupKey: string };
type ProductEntitlementConfig = { key: string };
type ValidPeriodConfig = { startsAt?: string; endsAt?: string };
type MaxRedemptionsConfig = { limit: number };

export function createStandardBusinessPolicies(): Array<BusinessPolicyDefinition<any>> {
  return [
    defineBusinessPolicy<MaxRedemptionsConfig>("coupon.max-redemptions-total", {
      validateConfig: validateLimitConfig,
      async evaluate(ctx, config) {
        if (ctx.target.type !== "coupon") return { allowed: true };
        const count = await ctx.repositories.coupons.countRedemptions({ couponId: ctx.target.value.id });
        return count >= config.limit ? { allowed: false, reason: "coupon_max_redemptions_total_reached" } : { allowed: true };
      }
    }),
    defineBusinessPolicy<MaxRedemptionsConfig>("coupon.max-redemptions-per-subject", {
      validateConfig: validateLimitConfig,
      async evaluate(ctx, config) {
        if (ctx.target.type !== "coupon") return { allowed: true };
        const count = await ctx.repositories.coupons.countRedemptions({ couponId: ctx.target.value.id, subject: ctx.subject });
        return count >= config.limit ? { allowed: false, reason: "coupon_max_redemptions_per_subject_reached" } : { allowed: true };
      }
    }),
    defineBusinessPolicy<ValidPeriodConfig>("coupon.valid-period", {
      validateConfig(config) {
        const value = (config ?? {}) as ValidPeriodConfig;
        if (value.startsAt !== undefined && typeof value.startsAt !== "string") throw new Error("startsAt must be a string");
        if (value.endsAt !== undefined && typeof value.endsAt !== "string") throw new Error("endsAt must be a string");
        return value;
      },
      evaluate(ctx, config) {
        const now = ctx.now.toISOString();
        if (config.startsAt && config.startsAt > now) return { allowed: false, reason: "coupon_not_started" };
        if (config.endsAt && config.endsAt <= now) return { allowed: false, reason: "coupon_expired" };
        return { allowed: true };
      }
    }),
    defineBusinessPolicy<EntitlementConfig>("subject.has-entitlement", {
      validateConfig: validateEntitlementConfig,
      async evaluate(ctx, config) {
        const entitlements = await ctx.repositories.readModels.activeEntitlements(ctx.subject);
        return entitlements.some((entitlement) => entitlement.key === config.key)
          ? { allowed: true }
          : { allowed: false, reason: "subject_missing_entitlement" };
      }
    }),
    defineBusinessPolicy<EntitlementConfig>("subject.not-has-entitlement", {
      validateConfig: validateEntitlementConfig,
      async evaluate(ctx, config) {
        const entitlements = await ctx.repositories.readModels.activeEntitlements(ctx.subject);
        return entitlements.some((entitlement) => entitlement.key === config.key)
          ? { allowed: false, reason: "subject_already_has_entitlement" }
          : { allowed: true };
      }
    }),
    defineBusinessPolicy("subject.has-active-subscription", {
      async evaluate(ctx) {
        const subscriptions = await ctx.repositories.readModels.activeSubscriptions(ctx.subject);
        return subscriptions.length > 0 ? { allowed: true } : { allowed: false, reason: "subject_missing_active_subscription" };
      }
    }),
    defineBusinessPolicy<PlanGroupConfig>("subject.has-active-subscription-in-group", {
      validateConfig: validatePlanGroupConfig,
      async evaluate(ctx, config) {
        const subscriptions = await activeSubscriptionsInGroup(ctx, config.groupKey);
        return subscriptions.length > 0 ? { allowed: true } : { allowed: false, reason: "subject_missing_active_subscription_in_group" };
      }
    }),
    defineBusinessPolicy<PlanGroupConfig>("subject.not-has-active-subscription-in-group", {
      validateConfig: validatePlanGroupConfig,
      async evaluate(ctx, config) {
        const subscriptions = await activeSubscriptionsInGroup(ctx, config.groupKey);
        return subscriptions.length > 0 ? { allowed: false, reason: "subject_already_has_active_subscription_in_group" } : { allowed: true };
      }
    }),
    defineBusinessPolicy("plan.only-one-active-per-group", {
      async evaluate(ctx) {
        if (ctx.target.type !== "plan" || !ctx.target.value.groupKey) return { allowed: true };
        const subscriptions = await activeSubscriptionsInGroup(ctx, ctx.target.value.groupKey);
        return subscriptions.length > 0 ? { allowed: false, reason: "plan_group_active_subscription_exists" } : { allowed: true };
      }
    }),
    defineBusinessPolicy<ProductEntitlementConfig>("product.requires-entitlement", {
      validateConfig: validateEntitlementConfig,
      async evaluate(ctx, config) {
        const entitlements = await ctx.repositories.readModels.activeEntitlements(ctx.subject);
        return entitlements.some((entitlement) => entitlement.key === config.key)
          ? { allowed: true }
          : { allowed: false, reason: "product_required_entitlement_missing" };
      }
    })
  ];
}

function validateLimitConfig(config: unknown): MaxRedemptionsConfig {
  const limit = (config as { limit?: unknown } | null)?.limit;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1) throw new Error("limit must be a positive integer");
  return { limit };
}

function validateEntitlementConfig(config: unknown): EntitlementConfig {
  const key = (config as { key?: unknown } | null)?.key;
  if (typeof key !== "string" || key.length === 0) throw new Error("key is required");
  return { key };
}

function validatePlanGroupConfig(config: unknown): PlanGroupConfig {
  const groupKey = (config as { groupKey?: unknown } | null)?.groupKey;
  if (typeof groupKey !== "string" || groupKey.length === 0) throw new Error("groupKey is required");
  return { groupKey };
}

async function activeSubscriptionsInGroup(
  ctx: BusinessPolicyContext,
  groupKey: string
): Promise<Array<{ id: BusinessId }>> {
  const subscriptions = await ctx.repositories.readModels.activeSubscriptions(ctx.subject);
  const plans = await Promise.all(subscriptions.map((subscription) => ctx.repositories.plans.findById(subscription.planId)));
  return subscriptions.filter((_, index) => plans[index]?.groupKey === groupKey);
}
