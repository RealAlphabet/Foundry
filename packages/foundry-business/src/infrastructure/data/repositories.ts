import type { DataStore, EntityRecord } from "foundry-data";
import { addMinorUnits } from "../../core/amounts.js";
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
  BusinessPolicySet,
  CursorPagination,
  Currency,
  BusinessOutboxEvent,
  Coupon,
  CouponRedemption,
  Entitlement,
  GiftCard,
  Grant,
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
  QuoteAmount,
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

export class DataCurrencyRepository implements CurrencyRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Currency, "id" | "createdAt">): Promise<Currency> {
    return this.data.repo(businessCurrencyEntity).create({
      ...input,
      createdAt: now()
    });
  }

  async findById(id: string): Promise<Currency | null> {
    return this.data.repo(businessCurrencyEntity).findById(id);
  }

  async findByCode(code: string): Promise<Currency | null> {
    const rows = await this.data.repo(businessCurrencyEntity).list({
      where: { code },
      limit: 1
    });
    return rows[0] ?? null;
  }

  async list(): Promise<Currency[]> {
    return this.data.repo(businessCurrencyEntity).list({
      orderBy: [{ field: "code", direction: "asc" }]
    });
  }
}

export class DataWalletRepository implements WalletRepository {
  constructor(private readonly data: DataStore) {}

  async create(owner: SubjectReference): Promise<Wallet> {
    return this.data.repo(businessWalletEntity).create({
      owner,
      createdAt: now()
    });
  }

  async findById(id: string): Promise<Wallet | null> {
    return this.data.repo(businessWalletEntity).findById(id);
  }

  async listByOwner(owner: SubjectReference): Promise<Wallet[]> {
    return this.data.repo(businessWalletEntity).list({
      where: { owner },
      orderBy: [{ field: "createdAt", direction: "asc" }]
    });
  }
}

export class DataLedgerRepository implements LedgerRepository {
  constructor(private readonly data: DataStore) {}

  async transact(input: {
    transaction: Omit<LedgerTransaction, "id" | "createdAt">;
    entries: Array<Omit<LedgerEntry, "id" | "transactionId" | "createdAt">>;
    allowNegativeBalances?: boolean;
  }): Promise<{ transaction: LedgerTransaction; entries: LedgerEntry[] }> {
    if (input.transaction.idempotencyKey) {
      const existing = await this.findTransactionByIdempotencyKey(input.transaction.idempotencyKey);
      if (existing) return existing;
    }

    const transaction = await this.data.repo(businessLedgerTransactionEntity).create({
      reason: input.transaction.reason,
      idempotencyKey: input.transaction.idempotencyKey ?? null,
      referenceType: input.transaction.referenceType ?? null,
      referenceId: input.transaction.referenceId ?? null,
      createdAt: now()
    });

    const entries: LedgerEntry[] = [];
    for (const raw of input.entries) {
      const entry = await this.data.repo(businessLedgerEntryEntity).create({
        transactionId: transaction.id,
        walletId: raw.walletId,
        currencyId: raw.currencyId,
        amount: raw.amount,
        createdAt: now()
      });

      const current = await this.findBalance(raw.walletId, raw.currencyId);
      const next = addMinorUnits(current?.amount ?? "0", raw.amount);
      if (!input.allowNegativeBalances && BigInt(next) < 0n) {
        throw new Error("negative_balance_not_allowed");
      }
      if (current) {
        await this.data.repo(businessBalanceEntity).update(current.id, { amount: next });
      } else {
        await this.data.repo(businessBalanceEntity).create({
          id: balanceId(raw.walletId, raw.currencyId),
          walletId: raw.walletId,
          currencyId: raw.currencyId,
          amount: next
        });
      }
      entries.push(mapLedgerEntryRecord(entry));
    }

    return { transaction: mapLedgerTransactionRecord(transaction), entries };
  }

  async listTransactions(): Promise<LedgerTransaction[]> {
    const records = await this.data.repo(businessLedgerTransactionEntity).list({
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapLedgerTransactionRecord);
  }

  async listBalances(walletId: string): Promise<Balance[]> {
    const records = await this.data.repo(businessBalanceEntity).list({
      where: { walletId },
      orderBy: [{ field: "currencyId", direction: "asc" }]
    });
    return records.map(mapBalanceRecord);
  }

  async listBalancesByOwner(owner: SubjectReference): Promise<Balance[]> {
    const wallets = await new DataWalletRepository(this.data).listByOwner(owner);
    const balances = await Promise.all(wallets.map((wallet) => this.listBalances(wallet.id)));
    return balances.flat();
  }

  private async findBalance(walletId: string, currencyId: string): Promise<BalanceRecord | null> {
    const rows = await this.data.repo(businessBalanceEntity).list({
      where: { walletId, currencyId },
      limit: 1
    });
    return rows[0] ?? null;
  }

  private async findTransactionByIdempotencyKey(
    idempotencyKey: string
  ): Promise<{ transaction: LedgerTransaction; entries: LedgerEntry[] } | null> {
    const rows = await this.data.repo(businessLedgerTransactionEntity).list({
      where: { idempotencyKey },
      limit: 1
    });
    const transaction = rows[0];
    if (!transaction) return null;
    const entries = await this.data.repo(businessLedgerEntryEntity).list({
      where: { transactionId: transaction.id },
      orderBy: [{ field: "createdAt", direction: "asc" }]
    });
    return {
      transaction: mapLedgerTransactionRecord(transaction),
      entries: entries.map(mapLedgerEntryRecord)
    };
  }
}

export class DataProductRepository implements ProductRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Product, "id" | "createdAt">): Promise<Product> {
    const record = await this.data.repo(businessProductEntity).create({
      key: input.key,
      displayName: input.displayName,
      grantsJson: input.grants,
      acquisitionOptionsJson: input.acquisitionOptions ?? null,
      policiesJson: input.policies ?? null,
      createdAt: now()
    });
    return mapProductRecord(record);
  }

  async findById(id: string): Promise<Product | null> {
    const record = await this.data.repo(businessProductEntity).findById(id);
    return record ? mapProductRecord(record) : null;
  }

  async list(): Promise<Product[]> {
    const records = await this.data.repo(businessProductEntity).list({
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapProductRecord);
  }
}

export class DataPriceRepository implements PriceRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Price, "id" | "createdAt">): Promise<Price> {
    return this.data.repo(businessPriceEntity).create({
      ...input,
      createdAt: now()
    });
  }

  async findById(id: string): Promise<Price | null> {
    return this.data.repo(businessPriceEntity).findById(id);
  }

  async findByKey(key: string): Promise<Price | null> {
    const rows = await this.data.repo(businessPriceEntity).list({
      where: { key },
      limit: 1
    });
    return rows[0] ?? null;
  }

  async list(): Promise<Price[]> {
    return this.data.repo(businessPriceEntity).list({
      orderBy: [{ field: "key", direction: "asc" }]
    });
  }
}

export class DataPlanRepository implements PlanRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Plan, "id" | "createdAt">): Promise<Plan> {
    const record = await this.data.repo(businessPlanEntity).create({
      key: input.key,
      groupKey: input.groupKey ?? null,
      displayName: input.displayName,
      priceCurrencyId: input.priceCurrencyId ?? null,
      priceAmount: input.priceAmount ?? null,
      durationDays: input.durationDays ?? null,
      grantsJson: input.grants,
      policiesJson: input.policies ?? null,
      createdAt: now()
    });
    return mapPlanRecord(record);
  }

  async findById(id: string): Promise<Plan | null> {
    const record = await this.data.repo(businessPlanEntity).findById(id);
    return record ? mapPlanRecord(record) : null;
  }

  async list(): Promise<Plan[]> {
    const records = await this.data.repo(businessPlanEntity).list({
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapPlanRecord);
  }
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

type ProductRecord = EntityRecord<typeof businessProductEntity>;
type WalletRecord = EntityRecord<typeof businessWalletEntity>;
type BalanceRecord = EntityRecord<typeof businessBalanceEntity>;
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

function mapProductRecord(record: ProductRecord): Product {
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

function mapWalletRecord(record: WalletRecord): Wallet {
  return {
    id: record.id,
    owner: record.owner,
    createdAt: record.createdAt
  };
}

function mapBalanceRecord(record: BalanceRecord): Balance {
  return {
    walletId: record.walletId,
    currencyId: record.currencyId,
    amount: record.amount
  };
}

function mapLedgerTransactionRecord(record: LedgerTransactionRecord): LedgerTransaction {
  return {
    id: record.id,
    reason: record.reason,
    idempotencyKey: record.idempotencyKey ?? undefined,
    referenceType: record.referenceType ?? undefined,
    referenceId: record.referenceId ?? undefined,
    createdAt: record.createdAt
  };
}

function mapLedgerEntryRecord(record: LedgerEntryRecord): LedgerEntry {
  return {
    id: record.id,
    transactionId: record.transactionId,
    walletId: record.walletId,
    currencyId: record.currencyId,
    amount: record.amount,
    createdAt: record.createdAt
  };
}

function mapPlanRecord(record: PlanRecord): Plan {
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

function mapInventoryDefinitionRecord(record: InventoryDefinitionRecord): InventoryItemDefinition {
  return {
    id: record.id,
    key: record.key,
    displayName: record.displayName,
    stackable: record.stackable,
    metadata: record.metadataJson,
    createdAt: record.createdAt
  };
}

function mapInventoryInstanceRecord(record: InventoryInstanceRecord): InventoryItemInstance {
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

function mapEntitlementRecord(record: EntitlementRecord): Entitlement {
  return {
    id: record.id,
    key: record.key,
    subject: record.subject,
    expiresAt: record.expiresAt ?? undefined,
    createdAt: record.createdAt,
    revokedAt: record.revokedAt ?? undefined
  };
}

function mapQuoteRecord(record: QuoteRecord): Quote {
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

function mapPurchaseRecord(record: PurchaseRecord): Purchase {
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

function mapSubscriptionRecord(record: SubscriptionRecord): Subscription {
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

function mapCouponRecord(record: CouponRecord): Coupon {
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

function mapGiftCardRecord(record: GiftCardRecord): GiftCard {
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

function mapIdempotencyRecord(record: IdempotencyEntityRecord): IdempotencyRecord {
  return {
    scope: record.scope,
    key: record.key,
    status: record.status,
    responseJson: record.responseJson ?? undefined,
    createdAt: record.createdAt,
    completedAt: record.completedAt ?? undefined
  };
}

function mapOutboxRecord(record: OutboxRecord): BusinessOutboxEvent {
  return {
    id: record.id,
    type: record.type,
    payload: record.payloadJson,
    actor: record.actor ?? undefined,
    createdAt: record.createdAt,
    dispatchedAt: record.dispatchedAt ?? undefined
  };
}

function now(): string {
  return new Date().toISOString();
}

function idempotencyId(scope: string, key: string): string {
  return `${encodeURIComponent(scope)}:${encodeURIComponent(key)}`;
}

function balanceId(walletId: string, currencyId: string): string {
  return `${encodeURIComponent(walletId)}:${encodeURIComponent(currencyId)}`;
}

function normalizeBusinessLimit(limit: number | undefined): number {
  if (!Number.isInteger(limit) || limit === undefined || limit < 1) {
    return 100;
  }
  return Math.min(limit, 500);
}
