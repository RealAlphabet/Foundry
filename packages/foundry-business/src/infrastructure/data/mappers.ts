import type { EntityRecord } from "foundry-data";
import type {
  AcquisitionOption,
  AcquisitionRequirement,
  Balance,
  BusinessOutboxEvent,
  BusinessPolicySet,
  Coupon,
  Entitlement,
  GiftCard,
  Grant,
  IdempotencyRecord,
  InventoryItemDefinition,
  InventoryItemInstance,
  LedgerEntry,
  LedgerTransaction,
  Plan,
  Product,
  Purchase,
  Quote,
  QuoteAmount,
  Subscription,
  Wallet
} from "../../core/types.js";
import {
  businessBalanceEntity,
  businessCouponEntity,
  businessEntitlementEntity,
  businessGiftCardEntity,
  businessIdempotencyEntity,
  businessInventoryDefinitionEntity,
  businessInventoryInstanceEntity,
  businessLedgerEntryEntity,
  businessLedgerTransactionEntity,
  businessOutboxEntity,
  businessPlanEntity,
  businessProductEntity,
  businessPurchaseEntity,
  businessQuoteEntity,
  businessSubscriptionEntity,
  businessWalletEntity
} from "./entities.js";

type ProductRecord = EntityRecord<typeof businessProductEntity>;
type WalletRecord = EntityRecord<typeof businessWalletEntity>;
export type BalanceRecord = EntityRecord<typeof businessBalanceEntity>;
type LedgerTransactionRecord = EntityRecord<typeof businessLedgerTransactionEntity>;
type LedgerEntryRecord = EntityRecord<typeof businessLedgerEntryEntity>;
type PlanRecord = EntityRecord<typeof businessPlanEntity>;
type InventoryDefinitionRecord = EntityRecord<typeof businessInventoryDefinitionEntity>;
type InventoryInstanceRecord = EntityRecord<typeof businessInventoryInstanceEntity>;
type EntitlementRecord = EntityRecord<typeof businessEntitlementEntity>;
type QuoteRecord = EntityRecord<typeof businessQuoteEntity>;
type PurchaseRecord = EntityRecord<typeof businessPurchaseEntity>;
type SubscriptionRecord = EntityRecord<typeof businessSubscriptionEntity>;
type CouponRecord = EntityRecord<typeof businessCouponEntity>;
type GiftCardRecord = EntityRecord<typeof businessGiftCardEntity>;
type IdempotencyEntityRecord = EntityRecord<typeof businessIdempotencyEntity>;
type OutboxRecord = EntityRecord<typeof businessOutboxEntity>;

export function mapProductRecord(record: ProductRecord): Product {
  return {
    id: record.id,
    key: record.key,
    displayName: record.displayName,
    grants: record.grantsJson as Grant[],
    acquisitionOptions: (record.acquisitionOptionsJson as AcquisitionOption[] | null) ?? undefined,
    policies: (record.policiesJson as BusinessPolicySet | null) ?? undefined,
    createdAt: record.createdAt
  };
}

export function mapWalletRecord(record: WalletRecord): Wallet {
  return {
    id: record.id,
    owner: record.owner,
    createdAt: record.createdAt
  };
}

export function mapBalanceRecord(record: BalanceRecord): Balance {
  return {
    walletId: record.walletId,
    currencyId: record.currencyId,
    amount: record.amount
  };
}

export function mapLedgerTransactionRecord(record: LedgerTransactionRecord): LedgerTransaction {
  return {
    id: record.id,
    reason: record.reason,
    idempotencyKey: record.idempotencyKey ?? undefined,
    referenceType: record.referenceType ?? undefined,
    referenceId: record.referenceId ?? undefined,
    createdAt: record.createdAt
  };
}

export function mapLedgerEntryRecord(record: LedgerEntryRecord): LedgerEntry {
  return {
    id: record.id,
    transactionId: record.transactionId,
    walletId: record.walletId,
    currencyId: record.currencyId,
    amount: record.amount,
    createdAt: record.createdAt
  };
}

export function mapPlanRecord(record: PlanRecord): Plan {
  return {
    id: record.id,
    key: record.key,
    groupKey: record.groupKey ?? undefined,
    displayName: record.displayName,
    priceCurrencyId: record.priceCurrencyId ?? undefined,
    priceAmount: record.priceAmount ?? undefined,
    durationDays: record.durationDays ?? undefined,
    grants: record.grantsJson as Grant[],
    policies: (record.policiesJson as BusinessPolicySet | null) ?? undefined,
    createdAt: record.createdAt
  };
}

export function mapInventoryDefinitionRecord(record: InventoryDefinitionRecord): InventoryItemDefinition {
  return {
    id: record.id,
    key: record.key,
    displayName: record.displayName,
    stackable: record.stackable,
    metadata: record.metadataJson,
    createdAt: record.createdAt
  };
}

export function mapInventoryInstanceRecord(record: InventoryInstanceRecord): InventoryItemInstance {
  return {
    id: record.id,
    definitionId: record.definitionId,
    owner: record.owner,
    quantity: record.quantity,
    metadata: record.metadataJson,
    createdAt: record.createdAt,
    revokedAt: record.revokedAt ?? undefined
  };
}

export function mapEntitlementRecord(record: EntitlementRecord): Entitlement {
  return {
    id: record.id,
    key: record.key,
    subject: record.subject,
    expiresAt: record.expiresAt ?? undefined,
    createdAt: record.createdAt,
    revokedAt: record.revokedAt ?? undefined
  };
}

export function mapQuoteRecord(record: QuoteRecord): Quote {
  return {
    id: record.id,
    subject: record.subject,
    productId: record.productId,
    optionKey: record.optionKey,
    requirements: record.requirementsJson as AcquisitionRequirement[],
    amounts: record.amountsJson as QuoteAmount[],
    status: record.status,
    expiresAt: record.expiresAt,
    createdAt: record.createdAt
  };
}

export function mapPurchaseRecord(record: PurchaseRecord): Purchase {
  return {
    id: record.id,
    subject: record.subject,
    productId: record.productId,
    optionKey: record.optionKey,
    quoteId: record.quoteId ?? undefined,
    status: record.status,
    createdAt: record.createdAt,
    completedAt: record.completedAt ?? undefined
  };
}

export function mapSubscriptionRecord(record: SubscriptionRecord): Subscription {
  return {
    id: record.id,
    subject: record.subject,
    planId: record.planId,
    status: record.status,
    startsAt: record.startsAt,
    expiresAt: record.expiresAt ?? undefined,
    cancelAtPeriodEnd: record.cancelAtPeriodEnd,
    cancelledAt: record.cancelledAt ?? undefined
  };
}

export function mapCouponRecord(record: CouponRecord): Coupon {
  return {
    id: record.id,
    code: record.code,
    effects: record.effectsJson as Coupon["effects"],
    maxRedemptions: record.maxRedemptions ?? undefined,
    redeemedCount: record.redeemedCount,
    expiresAt: record.expiresAt ?? undefined,
    policies: (record.policiesJson as BusinessPolicySet | null) ?? undefined,
    createdAt: record.createdAt,
    disabledAt: record.disabledAt ?? undefined
  };
}

export function mapGiftCardRecord(record: GiftCardRecord): GiftCard {
  return {
    id: record.id,
    code: record.code,
    couponId: record.couponId,
    prepaidValue: record.prepaidValue ?? undefined,
    policies: (record.policiesJson as BusinessPolicySet | null) ?? undefined,
    createdAt: record.createdAt,
    redeemedAt: record.redeemedAt ?? undefined
  };
}

export function mapIdempotencyRecord(record: IdempotencyEntityRecord): IdempotencyRecord {
  return {
    scope: record.scope,
    key: record.key,
    status: record.status,
    responseJson: record.responseJson ?? undefined,
    createdAt: record.createdAt,
    completedAt: record.completedAt ?? undefined
  };
}

export function mapOutboxRecord(record: OutboxRecord): BusinessOutboxEvent {
  return {
    id: record.id,
    type: record.type,
    payload: record.payloadJson,
    actor: record.actor ?? undefined,
    createdAt: record.createdAt,
    dispatchedAt: record.dispatchedAt ?? undefined
  };
}
