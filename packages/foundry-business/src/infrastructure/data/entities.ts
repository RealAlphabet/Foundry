import { defineEntity, field } from "foundry-data";

export const businessCurrencyEntity = defineEntity("business.currency", {
  collection: "business_currencies",
  fields: {
    id: field.id(),
    code: field.text().unique(),
    displayName: field.text(),
    decimals: field.integer(),
    transferable: field.boolean(),
    createdAt: field.datetime()
  },
  indexes: [["code"]]
});

export const businessWalletEntity = defineEntity("business.wallet", {
  collection: "business_wallets",
  fields: {
    id: field.id(),
    owner: field.subjectRef().indexed(),
    createdAt: field.datetime().indexed()
  },
  indexes: [["owner"], ["createdAt"]]
});

export const businessBalanceEntity = defineEntity("business.balance", {
  collection: "business_balances",
  fields: {
    id: field.id(),
    walletId: field.text().indexed(),
    currencyId: field.text().indexed(),
    amount: field.amount()
  },
  indexes: [["walletId"], ["currencyId"], ["walletId", "currencyId"]]
});

export const businessLedgerTransactionEntity = defineEntity("business.ledger.transaction", {
  collection: "business_ledger_transactions",
  fields: {
    id: field.id(),
    reason: field.text().indexed(),
    idempotencyKey: field.text().nullable().unique(),
    referenceType: field.text().nullable().indexed(),
    referenceId: field.text().nullable().indexed(),
    createdAt: field.datetime().indexed()
  },
  indexes: [["idempotencyKey"], ["referenceType", "referenceId"], ["createdAt"]]
});

export const businessLedgerEntryEntity = defineEntity("business.ledger.entry", {
  collection: "business_ledger_entries",
  fields: {
    id: field.id(),
    transactionId: field.text().indexed(),
    walletId: field.text().indexed(),
    currencyId: field.text().indexed(),
    amount: field.amount(),
    createdAt: field.datetime().indexed()
  },
  indexes: [["transactionId"], ["walletId"], ["currencyId"], ["createdAt"]]
});

export const businessProductEntity = defineEntity("business.product", {
  collection: "business_products",
  fields: {
    id: field.id(),
    key: field.text().unique(),
    displayName: field.text(),
    grantsJson: field.json<any[]>(),
    acquisitionOptionsJson: field.json<any[]>().nullable(),
    policiesJson: field.json<Record<string, any>>().nullable(),
    createdAt: field.datetime()
  },
  indexes: [["key"], ["createdAt"]]
});

export const businessPriceEntity = defineEntity("business.price", {
  collection: "business_prices",
  fields: {
    id: field.id(),
    key: field.text().unique(),
    currencyCode: field.text().indexed(),
    amount: field.amount(),
    decimals: field.integer(),
    active: field.boolean(),
    createdAt: field.datetime()
  },
  indexes: [["key"], ["currencyCode"]]
});

export const businessPlanEntity = defineEntity("business.plan", {
  collection: "business_plans",
  fields: {
    id: field.id(),
    key: field.text().unique(),
    groupKey: field.text().nullable().indexed(),
    displayName: field.text(),
    priceCurrencyId: field.text().nullable(),
    priceAmount: field.amount().nullable(),
    durationDays: field.integer().nullable(),
    grantsJson: field.json<any[]>(),
    policiesJson: field.json<Record<string, any>>().nullable(),
    createdAt: field.datetime()
  },
  indexes: [["key"], ["groupKey"], ["createdAt"]]
});

export const businessInventoryDefinitionEntity = defineEntity("business.inventory.definition", {
  collection: "business_inventory_definitions",
  fields: {
    id: field.id(),
    key: field.text().unique(),
    displayName: field.text(),
    stackable: field.boolean(),
    metadataJson: field.json<Record<string, any>>(),
    createdAt: field.datetime()
  },
  indexes: [["key"]]
});

export const businessInventoryInstanceEntity = defineEntity("business.inventory.instance", {
  collection: "business_inventory_instances",
  fields: {
    id: field.id(),
    definitionId: field.text().indexed(),
    owner: field.subjectRef().indexed(),
    quantity: field.integer(),
    metadataJson: field.json<Record<string, any>>(),
    createdAt: field.datetime(),
    revokedAt: field.datetime().nullable().indexed()
  },
  indexes: [["owner"], ["definitionId"], ["revokedAt"]]
});

export const businessEntitlementEntity = defineEntity("business.entitlement", {
  collection: "business_entitlements",
  fields: {
    id: field.id(),
    key: field.text().indexed(),
    subject: field.subjectRef().indexed(),
    expiresAt: field.datetime().nullable().indexed(),
    createdAt: field.datetime(),
    revokedAt: field.datetime().nullable().indexed()
  },
  indexes: [["subject"], ["key"], ["revokedAt"], ["expiresAt"]]
});

export const businessQuoteEntity = defineEntity("business.quote", {
  collection: "business_quotes",
  fields: {
    id: field.id(),
    subject: field.subjectRef().indexed(),
    productId: field.text().indexed(),
    optionKey: field.text(),
    requirementsJson: field.json<any[]>(),
    amountsJson: field.json<any[]>(),
    status: field.enumOf(["open", "expired", "completed"] as const).indexed(),
    expiresAt: field.datetime().indexed(),
    createdAt: field.datetime().indexed()
  },
  indexes: [["subject"], ["status", "expiresAt"], ["createdAt"]]
});

export const businessPurchaseEntity = defineEntity("business.purchase", {
  collection: "business_purchases",
  fields: {
    id: field.id(),
    subject: field.subjectRef().indexed(),
    productId: field.text().indexed(),
    optionKey: field.text(),
    quoteId: field.text().nullable().indexed(),
    status: field.enumOf(["completed", "payment_required", "cancelled"] as const).indexed(),
    createdAt: field.datetime().indexed(),
    completedAt: field.datetime().nullable()
  },
  indexes: [["subject"], ["quoteId"], ["status"], ["createdAt"]]
});

export const businessSubscriptionEntity = defineEntity("business.subscription", {
  collection: "business_subscriptions",
  fields: {
    id: field.id(),
    subject: field.subjectRef().indexed(),
    planId: field.text().indexed(),
    status: field.enumOf(["active", "cancelled", "expired"] as const).indexed(),
    startsAt: field.datetime().indexed(),
    expiresAt: field.datetime().nullable().indexed(),
    cancelAtPeriodEnd: field.boolean(),
    cancelledAt: field.datetime().nullable()
  },
  indexes: [["subject"], ["status", "expiresAt"], ["startsAt"]]
});

export const businessCouponEntity = defineEntity("business.coupon", {
  collection: "business_coupons",
  fields: {
    id: field.id(),
    code: field.text().unique(),
    effectsJson: field.json<any[]>(),
    maxRedemptions: field.integer().nullable(),
    redeemedCount: field.integer(),
    expiresAt: field.datetime().nullable().indexed(),
    policiesJson: field.json<Record<string, any>>().nullable(),
    createdAt: field.datetime().indexed(),
    disabledAt: field.datetime().nullable().indexed()
  },
  indexes: [["code"], ["expiresAt"], ["disabledAt"], ["createdAt"]]
});

export const businessCouponRedemptionEntity = defineEntity("business.coupon.redemption", {
  collection: "business_coupon_redemptions",
  fields: {
    id: field.id(),
    couponId: field.text().indexed(),
    subject: field.subjectRef().indexed(),
    createdAt: field.datetime().indexed()
  },
  indexes: [["couponId"], ["subject"], ["couponId", "subject"], ["createdAt"]]
});

export const businessGiftCardEntity = defineEntity("business.gift_card", {
  collection: "business_gift_cards",
  fields: {
    id: field.id(),
    code: field.text().unique(),
    couponId: field.text().indexed(),
    prepaidValue: field.amount().nullable(),
    policiesJson: field.json<Record<string, any>>().nullable(),
    createdAt: field.datetime().indexed(),
    redeemedAt: field.datetime().nullable().indexed()
  },
  indexes: [["code"], ["couponId"], ["redeemedAt"], ["createdAt"]]
});

export const businessIdempotencyEntity = defineEntity("business.idempotency", {
  collection: "business_idempotency",
  fields: {
    id: field.id(),
    scope: field.text().indexed(),
    key: field.text().indexed(),
    status: field.enumOf(["started", "completed"] as const).indexed(),
    responseJson: field.text().nullable(),
    createdAt: field.datetime(),
    completedAt: field.datetime().nullable()
  },
  indexes: [["scope", "key"], ["status"], ["createdAt"]]
});

export const businessOutboxEntity = defineEntity("business.outbox", {
  collection: "business_outbox",
  fields: {
    id: field.id(),
    type: field.text().indexed(),
    payloadJson: field.json<Record<string, any>>(),
    actor: field.subjectRef().nullable().indexed(),
    createdAt: field.datetime().indexed(),
    dispatchedAt: field.datetime().nullable().indexed()
  },
  indexes: [["dispatchedAt", "createdAt"], ["type"], ["actor"]]
});

export const businessCatalogEntities = [
  businessCurrencyEntity,
  businessProductEntity,
  businessPriceEntity,
  businessPlanEntity
] as const;

export const businessLedgerEntities = [
  businessWalletEntity,
  businessBalanceEntity,
  businessLedgerTransactionEntity,
  businessLedgerEntryEntity
] as const;

export const businessPossessionEntities = [
  businessInventoryDefinitionEntity,
  businessInventoryInstanceEntity,
  businessEntitlementEntity
] as const;

export const businessCommerceFlowEntities = [
  businessQuoteEntity,
  businessPurchaseEntity
] as const;

export const businessSubscriptionEntities = [
  businessSubscriptionEntity
] as const;

export const businessPromotionEntities = [
  businessCouponEntity,
  businessCouponRedemptionEntity,
  businessGiftCardEntity
] as const;

export const businessReliabilityEntities = [
  businessIdempotencyEntity,
  businessOutboxEntity
] as const;

export const businessDataEntities = [
  ...businessCatalogEntities,
  ...businessLedgerEntities,
  ...businessPossessionEntities,
  ...businessCommerceFlowEntities,
  ...businessSubscriptionEntities,
  ...businessPromotionEntities,
  ...businessReliabilityEntities
] as const;
