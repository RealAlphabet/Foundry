import type { ActionDefinition } from "foundation-core";
import type { PolicySet } from "foundry-policy";

export const businessActionNames = {
  productGrant: "business.product.grant",
  productPurchase: "business.product.purchase",
  subscriptionCreate: "business.subscription.create",
  subscriptionRenew: "business.subscription.renew",
  couponRedeem: "business.coupon.redeem",
  giftCardRedeem: "business.gift_card.redeem",
  ledgerTransactionCreate: "business.ledger.transaction.create"
} as const;

export type BusinessActionName = (typeof businessActionNames)[keyof typeof businessActionNames];

export type BusinessActionPolicyMap = Partial<Record<BusinessActionName, PolicySet>>;

export function createBusinessActionDefinitions(policies: BusinessActionPolicyMap = {}): ActionDefinition[] {
  return [
    defineBusinessAction(businessActionNames.productGrant, policies),
    defineBusinessAction(businessActionNames.productPurchase, policies),
    defineBusinessAction(businessActionNames.subscriptionCreate, policies),
    defineBusinessAction(businessActionNames.subscriptionRenew, policies),
    defineBusinessAction(businessActionNames.couponRedeem, policies),
    defineBusinessAction(businessActionNames.giftCardRedeem, policies),
    defineBusinessAction(businessActionNames.ledgerTransactionCreate, policies)
  ];
}

function defineBusinessAction(name: BusinessActionName, policies: BusinessActionPolicyMap): ActionDefinition {
  return {
    name,
    transaction: "required",
    policies: policies[name]
  };
}
