import type { DataStore } from "foundry-data";
import type {
  BusinessReadModelRepository,
  CurrencyRepository,
  EntitlementRepository,
  BusinessOutboxRepository,
  CouponRepository,
  GiftCardRepository,
  IdempotencyRepository,
  InventoryRepository,
  LedgerRepository,
  PlanRepository,
  PriceRepository,
  ProductRepository,
  PurchaseRepository,
  QuoteRepository,
  SubscriptionRepository,
  WalletRepository
} from "../../core/repositories.js";
import type {
  AcquisitionOption,
  AcquisitionRequirement,
  Balance,
  BusinessDiagnosticsSnapshot,
  BusinessId,
  CursorPagination,
  Currency,
  BusinessOutboxEvent,
  Coupon,
  CouponRedemption,
  Entitlement,
  GiftCard,
  IdempotencyRecord,
  InventoryItemDefinition,
  InventoryItemInstance,
  LedgerEntry,
  LedgerTransaction,
  PaginatedResult,
  Plan,
  Price,
  Product,
  Purchase,
  Quote,
  QuoteStatus,
  SubjectReference,
  Subscription,
  Wallet
} from "../../core/types.js";
import {
  businessBalanceEntity,
  businessCouponEntity,
  businessCouponRedemptionEntity,
  businessCurrencyEntity,
  businessEntitlementEntity,
  businessGiftCardEntity,
  businessIdempotencyEntity,
  businessInventoryDefinitionEntity,
  businessInventoryInstanceEntity,
  businessLedgerEntryEntity,
  businessLedgerTransactionEntity,
  businessOutboxEntity,
  businessPlanEntity,
  businessPriceEntity,
  businessProductEntity,
  businessPurchaseEntity,
  businessQuoteEntity,
  businessSubscriptionEntity,
  businessWalletEntity
} from "./entities.js";
import {
  mapBalanceRecord,
  type BalanceRecord,
  mapCouponRecord,
  mapEntitlementRecord,
  mapGiftCardRecord,
  mapIdempotencyRecord,
  mapInventoryDefinitionRecord,
  mapInventoryInstanceRecord,
  mapLedgerEntryRecord,
  mapLedgerTransactionRecord,
  mapOutboxRecord,
  mapPlanRecord,
  mapProductRecord,
  mapPurchaseRecord,
  mapQuoteRecord,
  mapSubscriptionRecord,
  mapWalletRecord
} from "./mappers.js";
import { DataCurrencyRepository, DataPlanRepository, DataPriceRepository, DataProductRepository } from "./repositories/catalog.js";
import { DataLedgerRepository, DataWalletRepository } from "./repositories/ledger.js";
import { idempotencyId, normalizeBusinessLimit, now } from "./repository-utils.js";

export { DataCurrencyRepository, DataPlanRepository, DataPriceRepository, DataProductRepository } from "./repositories/catalog.js";
export { DataLedgerRepository, DataWalletRepository } from "./repositories/ledger.js";

export interface DataBusinessCatalogRepositories {
  currencies: CurrencyRepository;
  products: ProductRepository;
  prices: PriceRepository;
  plans: PlanRepository;
}

export interface DataBusinessLedgerRepositories {
  wallets: WalletRepository;
  ledger: LedgerRepository;
}

export interface DataBusinessPossessionRepositories {
  inventory: InventoryRepository;
  entitlements: EntitlementRepository;
}

export interface DataBusinessCommerceFlowRepositories {
  quotes: QuoteRepository;
  purchases: PurchaseRepository;
}

export interface DataBusinessSubscriptionRepositories {
  subscriptions: SubscriptionRepository;
}

export interface DataBusinessPromotionRepositories {
  coupons: CouponRepository;
  giftCards: GiftCardRepository;
}

export interface DataBusinessReliabilityRepositories {
  idempotency: IdempotencyRepository;
  outbox: BusinessOutboxRepository;
}

export interface DataBusinessReadModelRepositories {
  readModels: BusinessReadModelRepository;
}

export function createDataBusinessCatalogRepositories(data: DataStore): DataBusinessCatalogRepositories {
  return {
    currencies: new DataCurrencyRepository(data),
    products: new DataProductRepository(data),
    prices: new DataPriceRepository(data),
    plans: new DataPlanRepository(data)
  };
}

export function createDataBusinessLedgerRepositories(data: DataStore): DataBusinessLedgerRepositories {
  return {
    wallets: new DataWalletRepository(data),
    ledger: new DataLedgerRepository(data)
  };
}

export function createDataBusinessPossessionRepositories(data: DataStore): DataBusinessPossessionRepositories {
  return {
    inventory: new DataInventoryRepository(data),
    entitlements: new DataEntitlementRepository(data)
  };
}

export function createDataBusinessCommerceFlowRepositories(data: DataStore): DataBusinessCommerceFlowRepositories {
  return {
    quotes: new DataQuoteRepository(data),
    purchases: new DataPurchaseRepository(data)
  };
}

export function createDataBusinessSubscriptionRepositories(data: DataStore): DataBusinessSubscriptionRepositories {
  return {
    subscriptions: new DataSubscriptionRepository(data)
  };
}

export function createDataBusinessPromotionRepositories(data: DataStore): DataBusinessPromotionRepositories {
  return {
    coupons: new DataCouponRepository(data),
    giftCards: new DataGiftCardRepository(data)
  };
}

export function createDataBusinessReliabilityRepositories(data: DataStore): DataBusinessReliabilityRepositories {
  return {
    idempotency: new DataIdempotencyRepository(data),
    outbox: new DataBusinessOutboxRepository(data)
  };
}

export function createDataBusinessReadModelRepositories(data: DataStore): DataBusinessReadModelRepositories {
  return {
    readModels: new DataBusinessReadModelRepository(data)
  };
}

export class DataInventoryRepository implements InventoryRepository {
  constructor(private readonly data: DataStore) {}

  async createDefinition(
    input: Omit<InventoryItemDefinition, "id" | "createdAt">
  ): Promise<InventoryItemDefinition> {
    const record = await this.data.repo(businessInventoryDefinitionEntity).create({
      key: input.key,
      displayName: input.displayName,
      stackable: input.stackable,
      metadataJson: input.metadata,
      createdAt: now()
    });
    return mapInventoryDefinitionRecord(record);
  }

  async findDefinitionById(id: string): Promise<InventoryItemDefinition | null> {
    const record = await this.data.repo(businessInventoryDefinitionEntity).findById(id);
    return record ? mapInventoryDefinitionRecord(record) : null;
  }

  async grant(input: Omit<InventoryItemInstance, "id" | "createdAt">): Promise<InventoryItemInstance> {
    const record = await this.data.repo(businessInventoryInstanceEntity).create({
      definitionId: input.definitionId,
      owner: input.owner,
      quantity: input.quantity,
      metadataJson: input.metadata,
      createdAt: now(),
      revokedAt: input.revokedAt ?? null
    });
    return mapInventoryInstanceRecord(record);
  }

  async listByOwner(owner: InventoryItemInstance["owner"]): Promise<InventoryItemInstance[]> {
    const records = await this.data.repo(businessInventoryInstanceEntity).list({
      where: { owner, revokedAt: { isNull: true } }
    });
    return records.map(mapInventoryInstanceRecord);
  }
}

export class DataEntitlementRepository implements EntitlementRepository {
  constructor(private readonly data: DataStore) {}

  async grant(input: Omit<Entitlement, "id" | "createdAt">): Promise<Entitlement> {
    const record = await this.data.repo(businessEntitlementEntity).create({
      key: input.key,
      subject: input.subject,
      expiresAt: input.expiresAt ?? null,
      createdAt: now(),
      revokedAt: input.revokedAt ?? null
    });
    return mapEntitlementRecord(record);
  }

  async listBySubject(subject: Entitlement["subject"]): Promise<Entitlement[]> {
    const records = await this.data.repo(businessEntitlementEntity).list({
      where: { subject, revokedAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapEntitlementRecord);
  }

  async revoke(id: string, revokedAt = now()): Promise<void> {
    await this.data.repo(businessEntitlementEntity).update(id, { revokedAt });
  }
}

export class DataQuoteRepository implements QuoteRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Quote, "id" | "createdAt">): Promise<Quote> {
    const record = await this.data.repo(businessQuoteEntity).create({
      subject: input.subject,
      productId: input.productId,
      optionKey: input.optionKey,
      requirementsJson: input.requirements,
      amountsJson: input.amounts,
      status: input.status,
      expiresAt: input.expiresAt,
      createdAt: now()
    });
    return mapQuoteRecord(record);
  }

  async findById(id: string): Promise<Quote | null> {
    const record = await this.data.repo(businessQuoteEntity).findById(id);
    return record ? mapQuoteRecord(record) : null;
  }

  async listBySubject(subject: Quote["subject"], options: CursorPagination = {}): Promise<PaginatedResult<Quote>> {
    const page = await this.data.repo(businessQuoteEntity).paginate({
      where: { subject },
      orderBy: [{ field: "createdAt", direction: "desc" }],
      limit: options.limit,
      cursor: options.cursor
    });
    return {
      items: page.items.map(mapQuoteRecord),
      nextCursor: page.nextCursor ?? undefined
    };
  }

  async listOpenExpired(now: string, limit = 100): Promise<Quote[]> {
    const records = await this.data.repo(businessQuoteEntity).list({
      where: { status: "open", expiresAt: { lte: now } },
      orderBy: [{ field: "expiresAt", direction: "asc" }],
      limit: normalizeBusinessLimit(limit)
    });
    return records.map(mapQuoteRecord);
  }

  async updateStatus(id: string, status: QuoteStatus): Promise<Quote> {
    const record = await this.data.repo(businessQuoteEntity).update(id, { status });
    return mapQuoteRecord(record);
  }
}

export class DataPurchaseRepository implements PurchaseRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Purchase, "id" | "createdAt">): Promise<Purchase> {
    const record = await this.data.repo(businessPurchaseEntity).create({
      subject: input.subject,
      productId: input.productId,
      optionKey: input.optionKey,
      quoteId: input.quoteId ?? null,
      status: input.status,
      createdAt: now(),
      completedAt: input.completedAt ?? null
    });
    return mapPurchaseRecord(record);
  }

  async findById(id: string): Promise<Purchase | null> {
    const record = await this.data.repo(businessPurchaseEntity).findById(id);
    return record ? mapPurchaseRecord(record) : null;
  }

  async findByQuoteId(quoteId: string): Promise<Purchase | null> {
    const rows = await this.data.repo(businessPurchaseEntity).list({
      where: { quoteId },
      limit: 1
    });
    return rows[0] ? mapPurchaseRecord(rows[0]) : null;
  }

  async listBySubject(subject: Purchase["subject"], options: CursorPagination = {}): Promise<PaginatedResult<Purchase>> {
    const page = await this.data.repo(businessPurchaseEntity).paginate({
      where: { subject },
      orderBy: [{ field: "createdAt", direction: "desc" }],
      limit: options.limit,
      cursor: options.cursor
    });
    return {
      items: page.items.map(mapPurchaseRecord),
      nextCursor: page.nextCursor ?? undefined
    };
  }

  async updateStatus(id: string, status: Purchase["status"], completedAt?: string): Promise<Purchase> {
    const record = await this.data.repo(businessPurchaseEntity).update(id, {
      status,
      completedAt: completedAt ?? null
    });
    return mapPurchaseRecord(record);
  }
}

export class DataSubscriptionRepository implements SubscriptionRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Subscription, "id">): Promise<Subscription> {
    const record = await this.data.repo(businessSubscriptionEntity).create({
      subject: input.subject,
      planId: input.planId,
      status: input.status,
      startsAt: input.startsAt,
      expiresAt: input.expiresAt ?? null,
      cancelAtPeriodEnd: input.cancelAtPeriodEnd,
      cancelledAt: input.cancelledAt ?? null
    });
    return mapSubscriptionRecord(record);
  }

  async findById(id: string): Promise<Subscription | null> {
    const record = await this.data.repo(businessSubscriptionEntity).findById(id);
    return record ? mapSubscriptionRecord(record) : null;
  }

  async listBySubject(subject: Subscription["subject"], options: CursorPagination = {}): Promise<PaginatedResult<Subscription>> {
    const page = await this.data.repo(businessSubscriptionEntity).paginate({
      where: { subject },
      orderBy: [{ field: "startsAt", direction: "desc" }],
      limit: options.limit,
      cursor: options.cursor
    });
    return {
      items: page.items.map(mapSubscriptionRecord),
      nextCursor: page.nextCursor ?? undefined
    };
  }

  async listActiveBySubject(subject: Subscription["subject"]): Promise<Subscription[]> {
    const records = await this.data.repo(businessSubscriptionEntity).list({
      where: { subject, status: "active" },
      orderBy: [{ field: "startsAt", direction: "desc" }]
    });
    return records.map(mapSubscriptionRecord);
  }

  async listActiveExpired(now: string, limit = 100): Promise<Subscription[]> {
    const records = await this.data.repo(businessSubscriptionEntity).list({
      where: { status: "active", expiresAt: { isNull: false, lte: now } },
      orderBy: [{ field: "expiresAt", direction: "asc" }],
      limit: normalizeBusinessLimit(limit)
    });
    return records.map(mapSubscriptionRecord);
  }

  async update(input: {
    id: string;
    status?: Subscription["status"];
    startsAt?: string;
    expiresAt?: string | null;
    cancelAtPeriodEnd?: boolean;
    cancelledAt?: string | null;
  }): Promise<Subscription> {
    const current = await this.findById(input.id);
    if (!current) throw new Error("subscription_not_found");
    const record = await this.data.repo(businessSubscriptionEntity).update(input.id, {
      status: input.status ?? current.status,
      startsAt: input.startsAt ?? current.startsAt,
      expiresAt: input.expiresAt === undefined ? current.expiresAt ?? null : input.expiresAt,
      cancelAtPeriodEnd: input.cancelAtPeriodEnd ?? current.cancelAtPeriodEnd,
      cancelledAt: input.cancelledAt === undefined ? current.cancelledAt ?? null : input.cancelledAt
    });
    return mapSubscriptionRecord(record);
  }
}

export class DataCouponRepository implements CouponRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Coupon, "id" | "redeemedCount" | "createdAt">): Promise<Coupon> {
    const record = await this.data.repo(businessCouponEntity).create({
      code: input.code,
      effectsJson: input.effects,
      maxRedemptions: input.maxRedemptions ?? null,
      redeemedCount: 0,
      expiresAt: input.expiresAt ?? null,
      policiesJson: input.policies ?? null,
      createdAt: now(),
      disabledAt: input.disabledAt ?? null
    });
    return mapCouponRecord(record);
  }

  async findByCode(code: string): Promise<Coupon | null> {
    const rows = await this.data.repo(businessCouponEntity).list({
      where: { code },
      limit: 1
    });
    return rows[0] ? mapCouponRecord(rows[0]) : null;
  }

  async countRedemptions(input: { couponId: string; subject?: SubjectReference }): Promise<number> {
    return this.data.repo(businessCouponRedemptionEntity).count(
      input.subject ? { couponId: input.couponId, subject: input.subject } : { couponId: input.couponId }
    );
  }

  async incrementRedemption(id: string): Promise<Coupon> {
    const current = await this.data.repo(businessCouponEntity).findById(id);
    if (!current) throw new Error("coupon_not_found");
    const record = await this.data.repo(businessCouponEntity).update(id, {
      redeemedCount: current.redeemedCount + 1
    });
    return mapCouponRecord(record);
  }

  async recordRedemption(couponId: string, subject: SubjectReference): Promise<CouponRedemption> {
    return this.data.repo(businessCouponRedemptionEntity).create({
      couponId,
      subject,
      createdAt: now()
    });
  }
}

export class DataGiftCardRepository implements GiftCardRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<GiftCard, "id" | "createdAt" | "redeemedAt">): Promise<GiftCard> {
    const record = await this.data.repo(businessGiftCardEntity).create({
      code: input.code,
      couponId: input.couponId,
      prepaidValue: input.prepaidValue ?? null,
      policiesJson: input.policies ?? null,
      createdAt: now(),
      redeemedAt: null
    });
    return mapGiftCardRecord(record);
  }

  async findByCode(code: string): Promise<GiftCard | null> {
    const rows = await this.data.repo(businessGiftCardEntity).list({
      where: { code },
      limit: 1
    });
    return rows[0] ? mapGiftCardRecord(rows[0]) : null;
  }

  async markRedeemed(id: string, redeemedAt = now()): Promise<GiftCard> {
    const record = await this.data.repo(businessGiftCardEntity).update(id, { redeemedAt });
    return mapGiftCardRecord(record);
  }
}

export class DataIdempotencyRepository implements IdempotencyRepository {
  constructor(private readonly data: DataStore) {}

  async find(scope: string, key: string): Promise<IdempotencyRecord | null> {
    const rows = await this.data.repo(businessIdempotencyEntity).list({
      where: { scope, key },
      limit: 1
    });
    return rows[0] ? mapIdempotencyRecord(rows[0]) : null;
  }

  async create(input: Pick<IdempotencyRecord, "scope" | "key" | "status">): Promise<IdempotencyRecord> {
    const record = await this.data.repo(businessIdempotencyEntity).create({
      id: idempotencyId(input.scope, input.key),
      scope: input.scope,
      key: input.key,
      status: input.status,
      responseJson: null,
      createdAt: now(),
      completedAt: null
    });
    return mapIdempotencyRecord(record);
  }

  async complete(scope: string, key: string, responseJson: string): Promise<IdempotencyRecord> {
    const existing = await this.find(scope, key);
    if (!existing) throw new Error("idempotency_not_found");
    const record = await this.data.repo(businessIdempotencyEntity).update(idempotencyId(scope, key), {
      status: "completed",
      responseJson,
      completedAt: now()
    });
    return mapIdempotencyRecord(record);
  }
}

export class DataBusinessOutboxRepository implements BusinessOutboxRepository {
  constructor(private readonly data: DataStore) {}

  async append(input: Omit<BusinessOutboxEvent, "id" | "createdAt" | "dispatchedAt">): Promise<BusinessOutboxEvent> {
    const record = await this.data.repo(businessOutboxEntity).create({
      type: input.type,
      payloadJson: input.payload,
      actor: input.actor ?? null,
      createdAt: now(),
      dispatchedAt: null
    });
    return mapOutboxRecord(record);
  }

  async listPending(limit = 100): Promise<BusinessOutboxEvent[]> {
    const records = await this.data.repo(businessOutboxEntity).list({
      where: { dispatchedAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "asc" }],
      limit: normalizeBusinessLimit(limit)
    });
    return records.map(mapOutboxRecord);
  }

  async markDispatched(id: string, dispatchedAt = now()): Promise<void> {
    await this.data.repo(businessOutboxEntity).update(id, { dispatchedAt });
  }

  async countPending(): Promise<number> {
    return this.data.repo(businessOutboxEntity).count({ dispatchedAt: { isNull: true } });
  }
}

export class DataBusinessReadModelRepository implements BusinessReadModelRepository {
  constructor(private readonly data: DataStore) {}

  async balancesByOwner(owner: SubjectReference): Promise<Balance[]> {
    return new DataLedgerRepository(this.data).listBalancesByOwner(owner);
  }

  async activeEntitlements(subject: SubjectReference): Promise<Entitlement[]> {
    const records = await this.data.repo(businessEntitlementEntity).list({
      where: {
        subject,
        revokedAt: { isNull: true },
        $or: [{ expiresAt: { isNull: true } }, { expiresAt: { gt: now() } }]
      },
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapEntitlementRecord);
  }

  async activeSubscriptions(subject: SubjectReference): Promise<Subscription[]> {
    const records = await this.data.repo(businessSubscriptionEntity).list({
      where: {
        subject,
        status: "active",
        $or: [{ expiresAt: { isNull: true } }, { expiresAt: { gt: now() } }]
      },
      orderBy: [{ field: "startsAt", direction: "desc" }]
    });
    return records.map(mapSubscriptionRecord);
  }

  async couponStats(couponId: string): Promise<{ couponId: string; redemptions: number }> {
    return {
      couponId,
      redemptions: await this.data.repo(businessCouponRedemptionEntity).count({ couponId })
    };
  }

  async diagnostics(): Promise<BusinessDiagnosticsSnapshot> {
    const denials = await this.data.repo(businessOutboxEntity).list({
      where: { type: "business.policy.denied" },
      limit: 500
    });
    const policyDenialsByAction: Record<string, number> = {};
    for (const denial of denials) {
      const action = typeof denial.payloadJson.action === "string" ? denial.payloadJson.action : "unknown";
      policyDenialsByAction[action] = (policyDenialsByAction[action] ?? 0) + 1;
    }

    return {
      outboxPending: await new DataBusinessOutboxRepository(this.data).countPending(),
      recentLedgerTransactions: await this.data.repo(businessLedgerTransactionEntity).count(),
      openQuotes: await this.data.repo(businessQuoteEntity).count({ status: "open" }),
      expiredOpenQuotes: await this.data.repo(businessQuoteEntity).count({ status: "open", expiresAt: { lte: now() } }),
      paymentRequiredPurchases: await this.data.repo(businessPurchaseEntity).count({ status: "payment_required" }),
      policyDenialsByAction
    };
  }
}
