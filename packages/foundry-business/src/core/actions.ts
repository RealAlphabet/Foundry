import type { ActionDefinition, ModuleActionOptions } from "foundation-core";
import { applyModuleActionOptions } from "foundation-core";
import type { PolicySet } from "foundry-policy";

export const businessActionNames = {
  currencyList: "business.currency.list",
  priceList: "business.price.list",
  walletList: "business.wallet.list",
  walletCreate: "business.wallet.create",
  walletBalanceList: "business.wallet.balance.list",
  balanceList: "business.balance.list",
  inventoryList: "business.inventory.list",
  entitlementList: "business.entitlement.list",
  productList: "business.product.list",
  productGrant: "business.product.grant",
  productPurchase: "business.product.purchase",
  purchaseList: "business.purchase.list",
  quoteList: "business.quote.list",
  planList: "business.plan.list",
  subscriptionList: "business.subscription.list",
  subscriptionCreate: "business.subscription.create",
  subscriptionRenew: "business.subscription.renew",
  subscriptionCancelAtPeriodEnd: "business.subscription.cancel_at_period_end",
  subscriptionCancel: "business.subscription.cancel",
  couponRedeem: "business.coupon.redeem",
  giftCardRedeem: "business.gift_card.redeem",
  ledgerTransactionCreate: "business.ledger.transaction.create"
} as const;

export type BusinessActionName = (typeof businessActionNames)[keyof typeof businessActionNames];

export interface BusinessActionOptions extends ModuleActionOptions {}

export type BusinessActionOptionsMap = Partial<Record<BusinessActionName, BusinessActionOptions>>;
export type BusinessActionPolicyMap = Partial<Record<BusinessActionName, PolicySet>>;

export function createBusinessActionDefinitions(options: BusinessActionOptionsMap = {}): ActionDefinition[] {
  return [
    defineBusinessReadAction(businessActionNames.currencyList, options),
    defineBusinessReadAction(businessActionNames.priceList, options),
    defineBusinessReadAction(businessActionNames.walletList, options),
    defineBusinessAction(businessActionNames.walletCreate, options),
    defineBusinessReadAction(businessActionNames.walletBalanceList, options),
    defineBusinessReadAction(businessActionNames.balanceList, options),
    defineBusinessReadAction(businessActionNames.inventoryList, options),
    defineBusinessReadAction(businessActionNames.entitlementList, options),
    defineBusinessReadAction(businessActionNames.productList, options),
    defineBusinessAction(businessActionNames.productGrant, options),
    defineBusinessAction(businessActionNames.productPurchase, options),
    defineBusinessReadAction(businessActionNames.purchaseList, options),
    defineBusinessReadAction(businessActionNames.quoteList, options),
    defineBusinessReadAction(businessActionNames.planList, options),
    defineBusinessReadAction(businessActionNames.subscriptionList, options),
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

function defineBusinessReadAction(name: BusinessActionName, options: BusinessActionOptionsMap): ActionDefinition {
  const overrides = options[name];
  return applyModuleActionOptions({
    name,
    transaction: "none"
  }, overrides);
}

function defineBusinessAction(name: BusinessActionName, options: BusinessActionOptionsMap): ActionDefinition {
  const overrides = options[name];
  return applyModuleActionOptions({
    name,
    transaction: "required"
  }, overrides);
}
