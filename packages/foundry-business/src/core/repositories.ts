import type { OutboxRepository } from "foundry-events";
import type {
  Balance,
  BusinessDiagnosticsSnapshot,
  BusinessId,
  BusinessOutboxEvent,
  Coupon,
  CouponRedemption,
  CursorPagination,
  Currency,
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
  QuoteStatus,
  SubjectReference,
  Subscription,
  Wallet
} from "./types.js";

export interface CurrencyRepository {
  create(input: Omit<Currency, "id" | "createdAt">): Promise<Currency>;
  findById(id: BusinessId): Promise<Currency | null>;
  findByCode(code: string): Promise<Currency | null>;
  list(): Promise<Currency[]>;
}

export interface WalletRepository {
  create(owner: SubjectReference): Promise<Wallet>;
  findById(id: BusinessId): Promise<Wallet | null>;
  listByOwner(owner: SubjectReference): Promise<Wallet[]>;
}

export interface LedgerRepository {
  transact(input: {
    transaction: Omit<LedgerTransaction, "id" | "createdAt">;
    entries: Array<Omit<LedgerEntry, "id" | "transactionId" | "createdAt">>;
    allowNegativeBalances?: boolean;
  }): Promise<{ transaction: LedgerTransaction; entries: LedgerEntry[] }>;
  listTransactions(subject?: SubjectReference): Promise<LedgerTransaction[]>;
  listBalances(walletId: BusinessId): Promise<Balance[]>;
  listBalancesByOwner(owner: SubjectReference): Promise<Balance[]>;
}

export interface InventoryRepository {
  createDefinition(input: Omit<InventoryItemDefinition, "id" | "createdAt">): Promise<InventoryItemDefinition>;
  findDefinitionById(id: BusinessId): Promise<InventoryItemDefinition | null>;
  grant(input: Omit<InventoryItemInstance, "id" | "createdAt">): Promise<InventoryItemInstance>;
  listByOwner(owner: SubjectReference): Promise<InventoryItemInstance[]>;
}

export interface EntitlementRepository {
  grant(input: Omit<Entitlement, "id" | "createdAt">): Promise<Entitlement>;
  listBySubject(subject: SubjectReference): Promise<Entitlement[]>;
  revoke(id: BusinessId, revokedAt?: string): Promise<void>;
}

export interface ProductRepository {
  create(input: Omit<Product, "id" | "createdAt">): Promise<Product>;
  findById(id: BusinessId): Promise<Product | null>;
  list(): Promise<Product[]>;
}

export interface PriceRepository {
  create(input: Omit<Price, "id" | "createdAt">): Promise<Price>;
  findById(id: BusinessId): Promise<Price | null>;
  findByKey(key: string): Promise<Price | null>;
  list(): Promise<Price[]>;
}

export interface QuoteRepository {
  create(input: Omit<Quote, "id" | "createdAt">): Promise<Quote>;
  findById(id: BusinessId): Promise<Quote | null>;
  listBySubject(subject: SubjectReference, options?: CursorPagination): Promise<PaginatedResult<Quote>>;
  listOpenExpired(now: string, limit?: number): Promise<Quote[]>;
  updateStatus(id: BusinessId, status: QuoteStatus): Promise<Quote>;
}

export interface PurchaseRepository {
  create(input: Omit<Purchase, "id" | "createdAt">): Promise<Purchase>;
  findById(id: BusinessId): Promise<Purchase | null>;
  findByQuoteId(quoteId: BusinessId): Promise<Purchase | null>;
  listBySubject(subject: SubjectReference, options?: CursorPagination): Promise<PaginatedResult<Purchase>>;
  updateStatus(id: BusinessId, status: Purchase["status"], completedAt?: string): Promise<Purchase>;
}

export interface PlanRepository {
  create(input: Omit<Plan, "id" | "createdAt">): Promise<Plan>;
  findById(id: BusinessId): Promise<Plan | null>;
  list(): Promise<Plan[]>;
}

export interface SubscriptionRepository {
  create(input: Omit<Subscription, "id">): Promise<Subscription>;
  findById(id: BusinessId): Promise<Subscription | null>;
  listBySubject(subject: SubjectReference, options?: CursorPagination): Promise<PaginatedResult<Subscription>>;
  listActiveBySubject(subject: SubjectReference): Promise<Subscription[]>;
  listActiveExpired(now: string, limit?: number): Promise<Subscription[]>;
  update(input: {
    id: BusinessId;
    status?: Subscription["status"];
    startsAt?: string;
    expiresAt?: string | null;
    cancelAtPeriodEnd?: boolean;
    cancelledAt?: string | null;
  }): Promise<Subscription>;
}

export interface CouponRepository {
  create(input: Omit<Coupon, "id" | "redeemedCount" | "createdAt">): Promise<Coupon>;
  findByCode(code: string): Promise<Coupon | null>;
  countRedemptions(input: { couponId: BusinessId; subject?: SubjectReference }): Promise<number>;
  incrementRedemption(id: BusinessId): Promise<Coupon>;
  recordRedemption(couponId: BusinessId, subject: SubjectReference): Promise<CouponRedemption>;
}

export interface GiftCardRepository {
  create(input: Omit<GiftCard, "id" | "createdAt" | "redeemedAt">): Promise<GiftCard>;
  findByCode(code: string): Promise<GiftCard | null>;
  markRedeemed(id: BusinessId, redeemedAt?: string): Promise<GiftCard>;
}

export interface IdempotencyRepository {
  find(scope: string, key: string): Promise<IdempotencyRecord | null>;
  create(input: Pick<IdempotencyRecord, "scope" | "key" | "status">): Promise<IdempotencyRecord>;
  complete(scope: string, key: string, responseJson: string): Promise<IdempotencyRecord>;
}

export interface BusinessOutboxRepository extends OutboxRepository<BusinessOutboxEvent> {
  append(input: Omit<BusinessOutboxEvent, "id" | "createdAt" | "dispatchedAt">): Promise<BusinessOutboxEvent>;
  listPending(limit?: number): Promise<BusinessOutboxEvent[]>;
  markDispatched(id: BusinessId, dispatchedAt?: string): Promise<void>;
  countPending(): Promise<number>;
}

export interface BusinessReadModelRepository {
  balancesByOwner(owner: SubjectReference): Promise<Balance[]>;
  activeEntitlements(subject: SubjectReference): Promise<Entitlement[]>;
  activeSubscriptions(subject: SubjectReference): Promise<Subscription[]>;
  couponStats(couponId: BusinessId): Promise<{ couponId: BusinessId; redemptions: number }>;
  diagnostics(): Promise<BusinessDiagnosticsSnapshot>;
}

export interface BusinessTransactionManager {
  run<T>(work: (repos: BusinessRepositories) => Promise<T> | T): Promise<T>;
}

export interface BusinessRepositories {
  transactions: BusinessTransactionManager;
  currencies: CurrencyRepository;
  wallets: WalletRepository;
  ledger: LedgerRepository;
  inventory: InventoryRepository;
  entitlements: EntitlementRepository;
  products: ProductRepository;
  prices: PriceRepository;
  quotes: QuoteRepository;
  purchases: PurchaseRepository;
  plans: PlanRepository;
  subscriptions: SubscriptionRepository;
  coupons: CouponRepository;
  giftCards: GiftCardRepository;
  idempotency: IdempotencyRepository;
  outbox: BusinessOutboxRepository;
  readModels: BusinessReadModelRepository;
}
