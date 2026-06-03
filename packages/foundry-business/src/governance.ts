import type { GovernanceResourceDescriptor } from "foundry-governance";
import { businessActionNames } from "./core/actions.js";
import {
  businessBalanceEntity,
  businessCouponEntity,
  businessCouponRedemptionEntity,
  businessCurrencyEntity,
  businessEntitlementEntity,
  businessGiftCardEntity,
  businessInventoryDefinitionEntity,
  businessInventoryInstanceEntity,
  businessLedgerEntryEntity,
  businessLedgerTransactionEntity,
  businessPlanEntity,
  businessPriceEntity,
  businessProductEntity,
  businessPurchaseEntity,
  businessQuoteEntity,
  businessSubscriptionEntity,
  businessWalletEntity
} from "./infrastructure/data/entities.js";

const moduleName = "foundry-business";

const subjectPrivacy = (field: string, onDelete: "retain" | "delete" | "anonymize" | "replace_with_tombstone" | "cancel_then_retain" | "delete_or_reassign" | "manual_review_required" = "retain") => ({
  field,
  onExport: "include" as const,
  onAnonymize: "replace_with_tombstone" as const,
  onDelete
});

export const businessGovernanceResources: GovernanceResourceDescriptor[] = [
  {
    key: "business.currency",
    module: moduleName,
    displayName: "Currency",
    source: { type: "data.entity", entity: businessCurrencyEntity },
    fields: {
      id: { read: true, update: false },
      code: { read: true, update: false },
      displayName: { read: true, update: true },
      decimals: { read: true, update: false },
      transferable: { read: true, update: true },
      createdAt: { read: true, update: false }
    },
    mutations: [{ type: "data.patch", allowedFields: ["displayName", "transferable"] }]
  },
  {
    key: "business.wallet",
    module: moduleName,
    displayName: "Wallet",
    source: { type: "data.entity", entity: businessWalletEntity },
    fields: {
      id: { read: true, update: false },
      owner: { read: true, update: false, subjectRef: true }
    },
    mutations: [{ type: "readonly", reason: "Wallet ownership is changed through domain services only." }],
    privacy: { subjectRefs: [subjectPrivacy("owner", "retain")] }
  },
  {
    key: "business.balance",
    module: moduleName,
    displayName: "Balance",
    source: { type: "data.entity", entity: businessBalanceEntity },
    fields: {
      walletId: { read: true, update: false },
      currencyId: { read: true, update: false },
      amount: { read: true, update: false }
    },
    mutations: [{ type: "readonly", reason: "Balances are derived from ledger entries." }],
    readModels: [
      {
        key: "business.balances.by_subject",
        description: "Balances grouped by subject wallets.",
        source: { type: "repository.read_model", name: "business.read_models.balancesBySubject" },
        parameters: [{ name: "subject", type: "subject", required: true }],
        pagination: { type: "cursor", defaultLimit: 50, maxLimit: 500 },
        result: { type: "list" }
      }
    ]
  },
  {
    key: "business.ledger.transaction",
    module: moduleName,
    displayName: "Ledger Transaction",
    source: { type: "data.entity", entity: businessLedgerTransactionEntity },
    fields: {
      id: { read: true, update: false },
      reason: { read: true, update: false },
      idempotencyKey: { read: true, update: false },
      referenceType: { read: true, update: false },
      referenceId: { read: true, update: false },
      createdAt: { read: true, update: false }
    },
    mutations: [{ type: "readonly", reason: "Ledger transactions are immutable accounting records." }],
    metrics: [
      {
        key: "business.ledger.transactions.recent",
        source: { type: "repository.read_model", name: "business.diagnostics.ledgerTransactionsRecent" },
        parameters: [{ name: "limit", type: "number" }],
        result: { type: "list" }
      }
    ]
  },
  {
    key: "business.ledger.entry",
    module: moduleName,
    displayName: "Ledger Entry",
    source: { type: "data.entity", entity: businessLedgerEntryEntity },
    fields: {
      id: { read: true, update: false },
      transactionId: { read: true, update: false },
      walletId: { read: true, update: false },
      currencyId: { read: true, update: false },
      amount: { read: true, update: false },
      createdAt: { read: true, update: false }
    },
    mutations: [{ type: "readonly", reason: "Ledger entries are immutable accounting records." }]
  },
  {
    key: "business.product",
    module: moduleName,
    displayName: "Product",
    source: { type: "data.entity", entity: businessProductEntity },
    fields: {
      key: { read: true, update: false },
      displayName: { read: true, update: true },
      grantsJson: { read: true, update: true },
      acquisitionOptionsJson: { read: true, update: true },
      policiesJson: { read: true, update: true }
    },
    mutations: [{ type: "data.patch", allowedFields: ["displayName", "grantsJson", "acquisitionOptionsJson", "policiesJson"] }],
    transitions: [
      {
        key: "grant",
        displayName: "Grant Product",
        mutation: { type: "runtime.action", action: businessActionNames.productGrant }
      },
      {
        key: "purchase",
        displayName: "Purchase Product",
        mutation: { type: "runtime.action", action: businessActionNames.productPurchase }
      }
    ]
  },
  {
    key: "business.price",
    module: moduleName,
    displayName: "Price",
    source: { type: "data.entity", entity: businessPriceEntity },
    fields: {
      key: { read: true, update: false },
      currencyCode: { read: true, update: true },
      amount: { read: true, update: true },
      decimals: { read: true, update: true },
      active: { read: true, update: true }
    },
    mutations: [{ type: "data.patch", allowedFields: ["currencyCode", "amount", "decimals", "active"] }]
  },
  {
    key: "business.plan",
    module: moduleName,
    displayName: "Plan",
    source: { type: "data.entity", entity: businessPlanEntity },
    fields: {
      key: { read: true, update: false },
      groupKey: { read: true, update: true },
      displayName: { read: true, update: true },
      priceCurrencyId: { read: true, update: true },
      priceAmount: { read: true, update: true },
      durationDays: { read: true, update: true },
      grantsJson: { read: true, update: true },
      policiesJson: { read: true, update: true }
    },
    mutations: [{ type: "data.patch", allowedFields: ["groupKey", "displayName", "priceCurrencyId", "priceAmount", "durationDays", "grantsJson", "policiesJson"] }]
  },
  {
    key: "business.inventory.definition",
    module: moduleName,
    displayName: "Inventory Definition",
    source: { type: "data.entity", entity: businessInventoryDefinitionEntity },
    fields: {
      key: { read: true, update: false },
      displayName: { read: true, update: true },
      stackable: { read: true, update: true },
      metadataJson: { read: true, update: true }
    },
    mutations: [{ type: "data.patch", allowedFields: ["displayName", "stackable", "metadataJson"] }]
  },
  {
    key: "business.inventory.instance",
    module: moduleName,
    displayName: "Inventory Instance",
    source: { type: "data.entity", entity: businessInventoryInstanceEntity },
    fields: {
      owner: { read: true, update: false, subjectRef: true },
      quantity: { read: true, update: false },
      metadataJson: { read: true, update: true },
      revokedAt: { read: true, update: false }
    },
    mutations: [{ type: "data.patch", allowedFields: ["metadataJson"] }],
    privacy: { subjectRefs: [subjectPrivacy("owner", "retain")] }
  },
  {
    key: "business.entitlement",
    module: moduleName,
    displayName: "Entitlement",
    source: { type: "data.entity", entity: businessEntitlementEntity },
    fields: {
      subject: { read: true, update: false, subjectRef: true },
      key: { read: true, update: false },
      expiresAt: { read: true, update: false },
      revokedAt: { read: true, update: false }
    },
    mutations: [{ type: "readonly", reason: "Entitlements are granted and revoked through domain services." }],
    privacy: { subjectRefs: [subjectPrivacy("subject", "retain")] },
    readModels: [
      {
        key: "business.entitlements.active",
        description: "Active entitlements by subject.",
        source: { type: "repository.read_model", name: "business.read_models.activeEntitlements" },
        parameters: [{ name: "subject", type: "subject", required: true }],
        pagination: { type: "cursor", defaultLimit: 50, maxLimit: 500 },
        result: { type: "list" }
      }
    ]
  },
  {
    key: "business.quote",
    module: moduleName,
    displayName: "Quote",
    source: { type: "data.entity", entity: businessQuoteEntity },
    fields: {
      subject: { read: true, update: false, subjectRef: true },
      status: { read: true, update: false }
    },
    mutations: [{ type: "readonly", reason: "Quotes are produced by pricing services." }],
    privacy: { subjectRefs: [subjectPrivacy("subject", "delete")] }
  },
  {
    key: "business.purchase",
    module: moduleName,
    displayName: "Purchase",
    source: { type: "data.entity", entity: businessPurchaseEntity },
    fields: {
      subject: { read: true, update: false, subjectRef: true },
      status: { read: true, update: false }
    },
    mutations: [{ type: "readonly", reason: "Purchases are finalized through product purchase actions." }],
    privacy: {
      subjectRefs: [subjectPrivacy("subject", "retain")],
      retention: { reason: "Commerce and accounting records must remain auditable." }
    }
  },
  {
    key: "business.subscription",
    module: moduleName,
    displayName: "Subscription",
    source: { type: "data.entity", entity: businessSubscriptionEntity },
    fields: {
      subject: { read: true, update: false, subjectRef: true },
      status: { read: true, update: false },
      cancelAtPeriodEnd: { read: true, update: false }
    },
    mutations: [{ type: "readonly", reason: "Subscription status changes must go through transitions." }],
    transitions: [
      {
        key: "renew",
        from: ["active"],
        to: ["active"],
        mutation: { type: "runtime.action", action: businessActionNames.subscriptionRenew }
      },
      {
        key: "cancel_at_period_end",
        from: ["active"],
        to: ["active"],
        mutation: { type: "runtime.action", action: businessActionNames.subscriptionCancelAtPeriodEnd }
      },
      {
        key: "cancel",
        from: ["active"],
        to: ["cancelled"],
        mutation: { type: "runtime.action", action: businessActionNames.subscriptionCancel }
      }
    ],
    privacy: { subjectRefs: [subjectPrivacy("subject", "cancel_then_retain")] },
    readModels: [
      {
        key: "business.subscriptions.active",
        description: "Active subscriptions by subject.",
        source: { type: "repository.read_model", name: "business.read_models.activeSubscriptions" },
        parameters: [
          { name: "subject", type: "subject" },
          { name: "groupKey", type: "string" }
        ],
        pagination: { type: "cursor", defaultLimit: 50, maxLimit: 500 },
        result: { type: "list" }
      }
    ]
  },
  {
    key: "business.coupon",
    module: moduleName,
    displayName: "Coupon",
    source: { type: "data.entity", entity: businessCouponEntity },
    fields: {
      code: { read: true, update: false },
      effectsJson: { read: true, update: false },
      policiesJson: { read: true, update: true },
      disabledAt: { read: true, update: true }
    },
    mutations: [{ type: "data.patch", allowedFields: ["policiesJson", "expiresAt", "disabledAt"] }],
    transitions: [
      {
        key: "redeem",
        mutation: { type: "runtime.action", action: businessActionNames.couponRedeem }
      }
    ],
    readModels: [
      {
        key: "business.coupon.redemption_stats",
        description: "Coupon redemption counts and per-subject stats.",
        source: { type: "repository.read_model", name: "business.read_models.couponStats" },
        parameters: [{ name: "couponId", type: "string" }],
        pagination: { type: "cursor", defaultLimit: 50, maxLimit: 500 },
        result: { type: "list" }
      }
    ]
  },
  {
    key: "business.coupon.redemption",
    module: moduleName,
    displayName: "Coupon Redemption",
    source: { type: "data.entity", entity: businessCouponRedemptionEntity },
    fields: {
      subject: { read: true, update: false, subjectRef: true }
    },
    mutations: [{ type: "readonly", reason: "Coupon redemptions are immutable usage records." }],
    privacy: { subjectRefs: [subjectPrivacy("subject", "retain")] }
  },
  {
    key: "business.gift_card",
    module: moduleName,
    displayName: "Gift Card",
    source: { type: "data.entity", entity: businessGiftCardEntity },
    fields: {
      code: { read: false, update: false },
      codeHash: { read: false, update: false, encrypted: true },
      couponId: { read: true, update: false },
      prepaidValue: { read: true, update: false },
      policiesJson: { read: true, update: true },
      redeemedAt: { read: true, update: false }
    },
    mutations: [{ type: "data.patch", allowedFields: ["policiesJson"] }],
    transitions: [
      {
        key: "redeem",
        mutation: { type: "runtime.action", action: businessActionNames.giftCardRedeem }
      }
    ]
  }
];
