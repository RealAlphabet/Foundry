import Database, { type Database as SQLiteDatabase } from "better-sqlite3";
import { SQLiteDataStore } from "foundry-data";
import type {
  BusinessOutboxRepository,
  BusinessReadModelRepository,
  BusinessRepositories,
  BusinessTransactionManager,
  CouponRepository,
  CurrencyRepository,
  EntitlementRepository,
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
import { businessDataEntities } from "../data/entities.js";
import {
  DataBusinessOutboxRepository,
  DataBusinessReadModelRepository,
  DataCouponRepository,
  DataCurrencyRepository,
  DataEntitlementRepository,
  DataGiftCardRepository,
  DataIdempotencyRepository,
  DataInventoryRepository,
  DataLedgerRepository,
  DataPlanRepository,
  DataPriceRepository,
  DataProductRepository,
  DataPurchaseRepository,
  DataQuoteRepository,
  DataSubscriptionRepository,
  DataWalletRepository
} from "../data/repositories.js";

export interface SQLiteBusinessOptions {
  path: string;
}

export class SQLiteBusinessPersistence implements BusinessRepositories {
  readonly db: SQLiteDatabase;
  readonly data: SQLiteDataStore;
  readonly transactions = new SQLiteBusinessTransactionManager(this);
  readonly currencies: CurrencyRepository;
  readonly wallets: WalletRepository;
  readonly ledger: LedgerRepository;
  readonly inventory: InventoryRepository;
  readonly entitlements: EntitlementRepository;
  readonly products: ProductRepository;
  readonly prices: PriceRepository;
  readonly quotes: QuoteRepository;
  readonly purchases: PurchaseRepository;
  readonly plans: PlanRepository;
  readonly subscriptions: SubscriptionRepository;
  readonly coupons: CouponRepository;
  readonly giftCards: GiftCardRepository;
  readonly idempotency: IdempotencyRepository;
  readonly outbox: BusinessOutboxRepository;
  readonly readModels: BusinessReadModelRepository;

  constructor(options: SQLiteBusinessOptions | SQLiteDatabase) {
    this.db = "path" in options ? new Database(options.path) : options;
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.data = new SQLiteDataStore(this.db);
    this.data.migrateSync([...businessDataEntities]);

    this.currencies = new DataCurrencyRepository(this.data);
    this.wallets = new DataWalletRepository(this.data);
    this.ledger = new DataLedgerRepository(this.data);
    this.products = new DataProductRepository(this.data);
    this.prices = new DataPriceRepository(this.data);
    this.plans = new DataPlanRepository(this.data);
    this.inventory = new DataInventoryRepository(this.data);
    this.entitlements = new DataEntitlementRepository(this.data);
    this.quotes = new DataQuoteRepository(this.data);
    this.purchases = new DataPurchaseRepository(this.data);
    this.subscriptions = new DataSubscriptionRepository(this.data);
    this.coupons = new DataCouponRepository(this.data);
    this.giftCards = new DataGiftCardRepository(this.data);
    this.idempotency = new DataIdempotencyRepository(this.data);
    this.outbox = new DataBusinessOutboxRepository(this.data);
    this.readModels = new DataBusinessReadModelRepository(this.data);
  }

  close(): void {
    this.db.close();
  }

}

class SQLiteBusinessTransactionManager implements BusinessTransactionManager {
  constructor(private readonly p: SQLiteBusinessPersistence) {}

  async run<T>(work: (repos: BusinessRepositories) => Promise<T> | T): Promise<T> {
    if (this.p.db.inTransaction) {
      return work(this.p);
    }

    this.p.db.prepare("BEGIN IMMEDIATE").run();
    try {
      const result = await work(this.p);
      this.p.db.prepare("COMMIT").run();
      return result;
    } catch (error) {
      this.p.db.prepare("ROLLBACK").run();
      throw error;
    }
  }
}
