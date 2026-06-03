import type { ActionAclMode, ActionCheck, ActionDefinition, ActionHooks } from "foundation-core";
import type { PolicySet } from "foundry-policy";

export const businessActionNames = {
  productGrant: "business.product.grant",
  productPurchase: "business.product.purchase",
  subscriptionCreate: "business.subscription.create",
  subscriptionRenew: "business.subscription.renew",
  subscriptionCancelAtPeriodEnd: "business.subscription.cancel_at_period_end",
  subscriptionCancel: "business.subscription.cancel",
  couponRedeem: "business.coupon.redeem",
  giftCardRedeem: "business.gift_card.redeem",
  ledgerTransactionCreate: "business.ledger.transaction.create"
} as const;

export type BusinessActionName = (typeof businessActionNames)[keyof typeof businessActionNames];

export interface BusinessActionOptions {
  policies?: PolicySet;
  acl?: ActionAclMode;
  checks?: ActionCheck[];
  hooks?: ActionHooks;
}

export type BusinessActionOptionsMap = Partial<Record<BusinessActionName, BusinessActionOptions>>;
export type BusinessActionPolicyMap = Partial<Record<BusinessActionName, PolicySet>>;

export function createBusinessActionDefinitions(options: BusinessActionOptionsMap = {}): ActionDefinition[] {
  return [
    defineBusinessAction(businessActionNames.productGrant, options),
    defineBusinessAction(businessActionNames.productPurchase, options),
    defineBusinessAction(businessActionNames.subscriptionCreate, options),
    defineBusinessAction(businessActionNames.subscriptionRenew, options),
    defineBusinessAction(businessActionNames.subscriptionCancelAtPeriodEnd, options),
    defineBusinessAction(businessActionNames.subscriptionCancel, options),
    defineBusinessAction(businessActionNames.couponRedeem, options),
    defineBusinessAction(businessActionNames.giftCardRedeem, options),
    defineBusinessAction(businessActionNames.ledgerTransactionCreate, options)
  ];
}

export function businessActionOptionsFromPolicies(policies: BusinessActionPolicyMap = {}): BusinessActionOptionsMap {
  return Object.fromEntries(Object.entries(policies).map(([name, policySet]) => [name, { policies: policySet }])) as BusinessActionOptionsMap;
}

function defineBusinessAction(name: BusinessActionName, options: BusinessActionOptionsMap): ActionDefinition {
  const overrides = options[name];
  return {
    name,
    transaction: "required",
    policies: overrides?.policies,
    acl: overrides?.acl,
    checks: overrides?.checks,
    hooks: overrides?.hooks
  };
}
