import type {
  Balance,
  BusinessId,
  Coupon,
  CouponRedemption,
  Currency,
  Entitlement,
  GiftCard,
  Grant,
  InventoryItemDefinition,
  InventoryItemInstance,
  LedgerEntry,
  LedgerTransaction,
  Plan,
  Product,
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
  create(ownerId: string): Promise<Wallet>;
  findById(id: BusinessId): Promise<Wallet | null>;
  listByOwner(ownerId: string): Promise<Wallet[]>;
}

export interface LedgerRepository {
  transact(input: {
    transaction: Omit<LedgerTransaction, "id" | "createdAt">;
    entries: Array<Omit<LedgerEntry, "id" | "transactionId" | "createdAt">>;
  }): Promise<{ transaction: LedgerTransaction; entries: LedgerEntry[] }>;
  listTransactions(subjectId?: string): Promise<LedgerTransaction[]>;
  listBalances(walletId: BusinessId): Promise<Balance[]>;
}

export interface InventoryRepository {
  createDefinition(input: Omit<InventoryItemDefinition, "id" | "createdAt">): Promise<InventoryItemDefinition>;
  findDefinitionById(id: BusinessId): Promise<InventoryItemDefinition | null>;
  grant(input: Omit<InventoryItemInstance, "id" | "createdAt">): Promise<InventoryItemInstance>;
  listByOwner(ownerId: string): Promise<InventoryItemInstance[]>;
}

export interface EntitlementRepository {
  grant(input: Omit<Entitlement, "id" | "createdAt">): Promise<Entitlement>;
  listBySubject(subjectId: string): Promise<Entitlement[]>;
  revoke(id: BusinessId, revokedAt?: string): Promise<void>;
}

export interface ProductRepository {
  create(input: Omit<Product, "id" | "createdAt">): Promise<Product>;
  findById(id: BusinessId): Promise<Product | null>;
  list(): Promise<Product[]>;
}

export interface PlanRepository {
  create(input: Omit<Plan, "id" | "createdAt">): Promise<Plan>;
  findById(id: BusinessId): Promise<Plan | null>;
  list(): Promise<Plan[]>;
}

export interface SubscriptionRepository {
  create(input: Omit<Subscription, "id">): Promise<Subscription>;
  listBySubject(subjectId: string): Promise<Subscription[]>;
  updateStatus(id: BusinessId, status: Subscription["status"], cancelledAt?: string): Promise<Subscription>;
}

export interface CouponRepository {
  create(input: Omit<Coupon, "id" | "redeemedCount" | "createdAt">): Promise<Coupon>;
  findByCode(code: string): Promise<Coupon | null>;
  countRedemptions(input: { couponId: BusinessId; subjectId?: string }): Promise<number>;
  incrementRedemption(id: BusinessId): Promise<Coupon>;
  recordRedemption(couponId: BusinessId, subjectId: string): Promise<CouponRedemption>;
}

export interface GiftCardRepository {
  create(input: Omit<GiftCard, "id" | "createdAt" | "redeemedAt">): Promise<GiftCard>;
  findByCode(code: string): Promise<GiftCard | null>;
  markRedeemed(id: BusinessId, redeemedAt?: string): Promise<GiftCard>;
}

export interface BusinessRepositories {
  currencies: CurrencyRepository;
  wallets: WalletRepository;
  ledger: LedgerRepository;
  inventory: InventoryRepository;
  entitlements: EntitlementRepository;
  products: ProductRepository;
  plans: PlanRepository;
  subscriptions: SubscriptionRepository;
  coupons: CouponRepository;
  giftCards: GiftCardRepository;
}
