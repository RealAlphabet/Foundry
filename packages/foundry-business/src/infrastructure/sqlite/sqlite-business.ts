import { randomUUID } from "node:crypto";
import Database, { type Database as SQLiteDatabase } from "better-sqlite3";
import { addMinorUnits } from "../../core/amounts.js";
import type { BusinessRepositories } from "../../core/repositories.js";
import type {
  Balance,
  AcquisitionOption,
  AcquisitionRequirement,
  BusinessDiagnosticsSnapshot,
  BusinessId,
  BusinessOutboxEvent,
  BusinessPolicySet,
  Coupon,
  CouponRedemption,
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
  QuoteAmount,
  SubjectReference,
  Subscription,
  Wallet
} from "../../core/types.js";

export interface SQLiteBusinessOptions {
  path: string;
}

export class SQLiteBusinessPersistence implements BusinessRepositories {
  readonly db: SQLiteDatabase;
  readonly transactions = new SQLiteBusinessTransactionManager(this);
  readonly currencies = new SQLiteCurrencyRepository(this);
  readonly wallets = new SQLiteWalletRepository(this);
  readonly ledger = new SQLiteLedgerRepository(this);
  readonly inventory = new SQLiteInventoryRepository(this);
  readonly entitlements = new SQLiteEntitlementRepository(this);
  readonly products = new SQLiteProductRepository(this);
  readonly prices = new SQLitePriceRepository(this);
  readonly quotes = new SQLiteQuoteRepository(this);
  readonly purchases = new SQLitePurchaseRepository(this);
  readonly plans = new SQLitePlanRepository(this);
  readonly subscriptions = new SQLiteSubscriptionRepository(this);
  readonly coupons = new SQLiteCouponRepository(this);
  readonly giftCards = new SQLiteGiftCardRepository(this);
  readonly idempotency = new SQLiteIdempotencyRepository(this);
  readonly outbox = new SQLiteBusinessOutboxRepository(this);
  readonly readModels = new SQLiteBusinessReadModelRepository(this);

  constructor(options: SQLiteBusinessOptions | SQLiteDatabase) {
    this.db = "path" in options ? new Database(options.path) : options;
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS business_currencies (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        decimals INTEGER NOT NULL,
        transferable INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_wallets (
        id TEXT PRIMARY KEY,
        owner_type TEXT NOT NULL DEFAULT 'user',
        owner_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_balances (
        wallet_id TEXT NOT NULL,
        currency_id TEXT NOT NULL,
        amount TEXT NOT NULL,
        PRIMARY KEY (wallet_id, currency_id)
      );

      CREATE TABLE IF NOT EXISTS business_ledger_transactions (
        id TEXT PRIMARY KEY,
        reason TEXT NOT NULL,
        idempotency_key TEXT UNIQUE,
        reference_type TEXT,
        reference_id TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_ledger_entries (
        id TEXT PRIMARY KEY,
        transaction_id TEXT NOT NULL,
        wallet_id TEXT NOT NULL,
        currency_id TEXT NOT NULL,
        amount TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_inventory_definitions (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        stackable INTEGER NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_inventory_instances (
        id TEXT PRIMARY KEY,
        definition_id TEXT NOT NULL,
        owner_type TEXT NOT NULL DEFAULT 'user',
        owner_id TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS business_entitlements (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL,
        subject_type TEXT NOT NULL DEFAULT 'user',
        subject_id TEXT NOT NULL,
        expires_at TEXT,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS business_products (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        grants_json TEXT NOT NULL,
        acquisition_options_json TEXT,
        policies_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_prices (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
        currency_code TEXT NOT NULL,
        amount TEXT NOT NULL,
        decimals INTEGER NOT NULL,
        active INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_quotes (
        id TEXT PRIMARY KEY,
        subject_type TEXT NOT NULL DEFAULT 'user',
        subject_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        option_key TEXT NOT NULL,
        requirements_json TEXT NOT NULL,
        amounts_json TEXT NOT NULL,
        status TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_purchases (
        id TEXT PRIMARY KEY,
        subject_type TEXT NOT NULL DEFAULT 'user',
        subject_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        option_key TEXT NOT NULL,
        quote_id TEXT,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        completed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS business_plans (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
        group_key TEXT,
        display_name TEXT NOT NULL,
        price_currency_id TEXT,
        price_amount TEXT,
        duration_days INTEGER,
        grants_json TEXT NOT NULL,
        policies_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_subscriptions (
        id TEXT PRIMARY KEY,
        subject_type TEXT NOT NULL DEFAULT 'user',
        subject_id TEXT NOT NULL,
        plan_id TEXT NOT NULL,
        status TEXT NOT NULL,
        starts_at TEXT NOT NULL,
        expires_at TEXT,
        cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
        cancelled_at TEXT
      );

      CREATE TABLE IF NOT EXISTS business_coupons (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        effects_json TEXT NOT NULL,
        max_redemptions INTEGER,
        redeemed_count INTEGER NOT NULL,
        expires_at TEXT,
        policies_json TEXT,
        created_at TEXT NOT NULL,
        disabled_at TEXT
      );

      CREATE TABLE IF NOT EXISTS business_coupon_redemptions (
        id TEXT PRIMARY KEY,
        coupon_id TEXT NOT NULL,
        subject_type TEXT NOT NULL DEFAULT 'user',
        subject_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_gift_cards (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        coupon_id TEXT NOT NULL,
        prepaid_value TEXT,
        policies_json TEXT,
        created_at TEXT NOT NULL,
        redeemed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS business_idempotency (
        scope TEXT NOT NULL,
        key TEXT NOT NULL,
        status TEXT NOT NULL,
        response_json TEXT,
        created_at TEXT NOT NULL,
        completed_at TEXT,
        PRIMARY KEY (scope, key)
      );

      CREATE TABLE IF NOT EXISTS business_outbox (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        actor_type TEXT,
        actor_id TEXT,
        created_at TEXT NOT NULL,
        dispatched_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_business_wallets_owner ON business_wallets(owner_type, owner_id);
      CREATE INDEX IF NOT EXISTS idx_business_inventory_owner ON business_inventory_instances(owner_type, owner_id);
      CREATE INDEX IF NOT EXISTS idx_business_entitlements_subject ON business_entitlements(subject_type, subject_id);
      CREATE INDEX IF NOT EXISTS idx_business_quotes_subject ON business_quotes(subject_type, subject_id);
      CREATE INDEX IF NOT EXISTS idx_business_purchases_subject ON business_purchases(subject_type, subject_id);
      CREATE INDEX IF NOT EXISTS idx_business_subscriptions_subject ON business_subscriptions(subject_type, subject_id);
      CREATE INDEX IF NOT EXISTS idx_business_coupon_redemptions_subject ON business_coupon_redemptions(subject_type, subject_id);
      CREATE INDEX IF NOT EXISTS idx_business_outbox_pending ON business_outbox(dispatched_at, created_at);
    `);

    this.ensureColumn("business_wallets", "owner_type", "TEXT NOT NULL DEFAULT 'user'");
    this.ensureColumn("business_inventory_instances", "owner_type", "TEXT NOT NULL DEFAULT 'user'");
    this.ensureColumn("business_entitlements", "subject_type", "TEXT NOT NULL DEFAULT 'user'");
    this.ensureColumn("business_products", "policies_json", "TEXT");
    this.ensureColumn("business_products", "acquisition_options_json", "TEXT");
    this.ensureColumn("business_plans", "group_key", "TEXT");
    this.ensureColumn("business_plans", "policies_json", "TEXT");
    this.ensureColumn("business_subscriptions", "subject_type", "TEXT NOT NULL DEFAULT 'user'");
    this.ensureColumn("business_subscriptions", "cancel_at_period_end", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("business_coupons", "policies_json", "TEXT");
    this.ensureColumn("business_coupon_redemptions", "subject_type", "TEXT NOT NULL DEFAULT 'user'");
    this.ensureColumn("business_gift_cards", "policies_json", "TEXT");
    this.ensureColumn("business_ledger_transactions", "idempotency_key", "TEXT");
    this.ensureUniqueIndex("idx_business_ledger_idempotency", "business_ledger_transactions", "idempotency_key");
  }

  private ensureColumn(tableName: string, columnName: string, definition: string): void {
    const columns = this.db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === columnName)) {
      this.db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`).run();
    }
  }

  private ensureUniqueIndex(indexName: string, tableName: string, columnName: string): void {
    this.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS ${indexName} ON ${tableName}(${columnName}) WHERE ${columnName} IS NOT NULL`).run();
  }
}

class SQLiteBusinessTransactionManager {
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

class SQLiteCurrencyRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Currency, "id" | "createdAt">): Promise<Currency> {
    const currency: Currency = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_currencies (id, code, display_name, decimals, transferable, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(currency.id, currency.code, currency.displayName, currency.decimals, currency.transferable ? 1 : 0, currency.createdAt);
    return currency;
  }
  async findById(id: BusinessId): Promise<Currency | null> {
    const row = this.p.db.prepare("SELECT * FROM business_currencies WHERE id = ?").get(id);
    return row ? mapCurrency(row as Row) : null;
  }
  async findByCode(code: string): Promise<Currency | null> {
    const row = this.p.db.prepare("SELECT * FROM business_currencies WHERE code = ?").get(code);
    return row ? mapCurrency(row as Row) : null;
  }
  async list(): Promise<Currency[]> {
    return (this.p.db.prepare("SELECT * FROM business_currencies ORDER BY code").all() as Row[]).map(mapCurrency);
  }
}

class SQLiteWalletRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(owner: SubjectReference): Promise<Wallet> {
    const wallet: Wallet = { id: randomUUID(), owner, createdAt: now() };
    this.p.db.prepare(`
      INSERT INTO business_wallets (id, owner_type, owner_id, created_at)
      VALUES (?, ?, ?, ?)
    `).run(wallet.id, owner.type, owner.id, wallet.createdAt);
    return wallet;
  }
  async findById(id: BusinessId): Promise<Wallet | null> {
    const row = this.p.db.prepare("SELECT * FROM business_wallets WHERE id = ?").get(id);
    return row ? mapWallet(row as Row) : null;
  }
  async listByOwner(owner: SubjectReference): Promise<Wallet[]> {
    return (this.p.db.prepare(`
      SELECT * FROM business_wallets WHERE owner_type = ? AND owner_id = ? ORDER BY created_at
    `).all(owner.type, owner.id) as Row[]).map(mapWallet);
  }
}

class SQLiteLedgerRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async transact(input: {
    transaction: Omit<LedgerTransaction, "id" | "createdAt">;
    entries: Array<Omit<LedgerEntry, "id" | "transactionId" | "createdAt">>;
    allowNegativeBalances?: boolean;
  }): Promise<{ transaction: LedgerTransaction; entries: LedgerEntry[] }> {
    if (input.transaction.idempotencyKey) {
      const existing = this.findTransactionByIdempotencyKey(input.transaction.idempotencyKey);
      if (existing) return existing;
    }

    const transaction: LedgerTransaction = { id: randomUUID(), createdAt: now(), ...input.transaction };
    this.p.db.prepare(`
      INSERT INTO business_ledger_transactions (id, reason, idempotency_key, reference_type, reference_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      transaction.id,
      transaction.reason,
      transaction.idempotencyKey ?? null,
      transaction.referenceType ?? null,
      transaction.referenceId ?? null,
      transaction.createdAt
    );

    const entries: LedgerEntry[] = [];
    for (const raw of input.entries) {
      const entry: LedgerEntry = { id: randomUUID(), transactionId: transaction.id, createdAt: now(), ...raw };
      this.p.db.prepare(`
        INSERT INTO business_ledger_entries (id, transaction_id, wallet_id, currency_id, amount, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(entry.id, entry.transactionId, entry.walletId, entry.currencyId, entry.amount, entry.createdAt);
      const current = this.p.db.prepare("SELECT amount FROM business_balances WHERE wallet_id = ? AND currency_id = ?").get(entry.walletId, entry.currencyId) as { amount: string } | undefined;
      const next = addMinorUnits(current?.amount ?? "0", entry.amount);
      if (!input.allowNegativeBalances && BigInt(next) < 0n) {
        throw new Error("negative_balance_not_allowed");
      }
      this.p.db.prepare(`
        INSERT INTO business_balances (wallet_id, currency_id, amount)
        VALUES (?, ?, ?)
        ON CONFLICT(wallet_id, currency_id) DO UPDATE SET amount = excluded.amount
      `).run(entry.walletId, entry.currencyId, next);
      entries.push(entry);
    }
    return { transaction, entries };
  }
  async listTransactions(): Promise<LedgerTransaction[]> {
    return (this.p.db.prepare("SELECT * FROM business_ledger_transactions ORDER BY created_at DESC").all() as Row[]).map(mapLedgerTransaction);
  }
  async listBalances(walletId: BusinessId): Promise<Balance[]> {
    return (this.p.db.prepare("SELECT * FROM business_balances WHERE wallet_id = ?").all(walletId) as Row[]).map(mapBalance);
  }
  async listBalancesByOwner(owner: SubjectReference): Promise<Balance[]> {
    return this.p.readModels.balancesByOwner(owner);
  }
  private findTransactionByIdempotencyKey(idempotencyKey: string): { transaction: LedgerTransaction; entries: LedgerEntry[] } | null {
    const row = this.p.db.prepare("SELECT * FROM business_ledger_transactions WHERE idempotency_key = ?").get(idempotencyKey);
    if (!row) return null;
    const transaction = mapLedgerTransaction(row as Row);
    const entries = (this.p.db.prepare("SELECT * FROM business_ledger_entries WHERE transaction_id = ? ORDER BY created_at").all(transaction.id) as Row[]).map(mapLedgerEntry);
    return { transaction, entries };
  }
}

class SQLiteInventoryRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async createDefinition(input: Omit<InventoryItemDefinition, "id" | "createdAt">): Promise<InventoryItemDefinition> {
    const definition = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_inventory_definitions (id, key, display_name, stackable, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(definition.id, definition.key, definition.displayName, definition.stackable ? 1 : 0, JSON.stringify(definition.metadata), definition.createdAt);
    return definition;
  }
  async findDefinitionById(id: BusinessId): Promise<InventoryItemDefinition | null> {
    const row = this.p.db.prepare("SELECT * FROM business_inventory_definitions WHERE id = ?").get(id);
    return row ? mapInventoryDefinition(row as Row) : null;
  }
  async grant(input: Omit<InventoryItemInstance, "id" | "createdAt">): Promise<InventoryItemInstance> {
    const item = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_inventory_instances (id, definition_id, owner_type, owner_id, quantity, metadata_json, created_at, revoked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(item.id, item.definitionId, item.owner.type, item.owner.id, item.quantity, JSON.stringify(item.metadata), item.createdAt, item.revokedAt ?? null);
    return item;
  }
  async listByOwner(owner: SubjectReference): Promise<InventoryItemInstance[]> {
    return (this.p.db.prepare(`
      SELECT * FROM business_inventory_instances
      WHERE owner_type = ? AND owner_id = ? AND revoked_at IS NULL
    `).all(owner.type, owner.id) as Row[]).map(mapInventoryItem);
  }
}

class SQLiteEntitlementRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async grant(input: Omit<Entitlement, "id" | "createdAt">): Promise<Entitlement> {
    const entitlement = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_entitlements (id, key, subject_type, subject_id, expires_at, created_at, revoked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(entitlement.id, entitlement.key, entitlement.subject.type, entitlement.subject.id, entitlement.expiresAt ?? null, entitlement.createdAt, entitlement.revokedAt ?? null);
    return entitlement;
  }
  async listBySubject(subject: SubjectReference): Promise<Entitlement[]> {
    return (this.p.db.prepare(`
      SELECT * FROM business_entitlements
      WHERE subject_type = ? AND subject_id = ? AND revoked_at IS NULL
      ORDER BY created_at DESC
    `).all(subject.type, subject.id) as Row[]).map(mapEntitlement);
  }
  async revoke(id: BusinessId, revokedAt = now()): Promise<void> {
    this.p.db.prepare("UPDATE business_entitlements SET revoked_at = ? WHERE id = ?").run(revokedAt, id);
  }
}

class SQLiteProductRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Product, "id" | "createdAt">): Promise<Product> {
    const product = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_products (id, key, display_name, grants_json, acquisition_options_json, policies_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      product.id,
      product.key,
      product.displayName,
      JSON.stringify(product.grants),
      product.acquisitionOptions ? JSON.stringify(product.acquisitionOptions) : null,
      stringifyPolicySet(product.policies),
      product.createdAt
    );
    return product;
  }
  async findById(id: BusinessId): Promise<Product | null> {
    const row = this.p.db.prepare("SELECT * FROM business_products WHERE id = ?").get(id);
    return row ? mapProduct(row as Row) : null;
  }
  async list(): Promise<Product[]> {
    return (this.p.db.prepare("SELECT * FROM business_products ORDER BY created_at DESC").all() as Row[]).map(mapProduct);
  }
}

class SQLitePriceRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Price, "id" | "createdAt">): Promise<Price> {
    const price = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_prices (id, key, currency_code, amount, decimals, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(price.id, price.key, price.currencyCode, price.amount, price.decimals, price.active ? 1 : 0, price.createdAt);
    return price;
  }
  async findById(id: BusinessId): Promise<Price | null> {
    const row = this.p.db.prepare("SELECT * FROM business_prices WHERE id = ?").get(id);
    return row ? mapPrice(row as Row) : null;
  }
  async findByKey(key: string): Promise<Price | null> {
    const row = this.p.db.prepare("SELECT * FROM business_prices WHERE key = ?").get(key);
    return row ? mapPrice(row as Row) : null;
  }
  async list(): Promise<Price[]> {
    return (this.p.db.prepare("SELECT * FROM business_prices ORDER BY key").all() as Row[]).map(mapPrice);
  }
}

class SQLiteQuoteRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Quote, "id" | "createdAt">): Promise<Quote> {
    const quote = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_quotes (id, subject_type, subject_id, product_id, option_key, requirements_json, amounts_json, status, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      quote.id,
      quote.subject.type,
      quote.subject.id,
      quote.productId,
      quote.optionKey,
      JSON.stringify(quote.requirements),
      JSON.stringify(quote.amounts),
      quote.status,
      quote.expiresAt,
      quote.createdAt
    );
    return quote;
  }
  async findById(id: BusinessId): Promise<Quote | null> {
    const row = this.p.db.prepare("SELECT * FROM business_quotes WHERE id = ?").get(id);
    return row ? mapQuote(row as Row) : null;
  }
  async listBySubject(subject: SubjectReference, options: { limit?: number; cursor?: string } = {}): Promise<PaginatedResult<Quote>> {
    const cursor = decodeCursor(options.cursor);
    const limit = normalizeLimit(options.limit);
    const rows = cursor
      ? this.p.db.prepare(`
          SELECT * FROM business_quotes
          WHERE subject_type = ? AND subject_id = ?
            AND (created_at < ? OR (created_at = ? AND id < ?))
          ORDER BY created_at DESC, id DESC
          LIMIT ?
        `).all(subject.type, subject.id, cursor.value, cursor.value, cursor.id, limit + 1)
      : this.p.db.prepare(`
      SELECT * FROM business_quotes
      WHERE subject_type = ? AND subject_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `).all(subject.type, subject.id, limit + 1);
    return pageFromRows(rows as Row[], limit, mapQuote, (quote) => encodeCursor(quote.createdAt, quote.id));
  }
  async listOpenExpired(expiresBefore: string, limit = 100): Promise<Quote[]> {
    return (this.p.db.prepare(`
      SELECT * FROM business_quotes
      WHERE status = 'open' AND expires_at <= ?
      ORDER BY expires_at
      LIMIT ?
    `).all(expiresBefore, normalizeLimit(limit)) as Row[]).map(mapQuote);
  }
  async updateStatus(id: BusinessId, status: Quote["status"]): Promise<Quote> {
    this.p.db.prepare("UPDATE business_quotes SET status = ? WHERE id = ?").run(status, id);
    return mapQuote(this.p.db.prepare("SELECT * FROM business_quotes WHERE id = ?").get(id) as Row);
  }
}

class SQLitePurchaseRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Purchase, "id" | "createdAt">): Promise<Purchase> {
    const purchase = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_purchases (id, subject_type, subject_id, product_id, option_key, quote_id, status, created_at, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      purchase.id,
      purchase.subject.type,
      purchase.subject.id,
      purchase.productId,
      purchase.optionKey,
      purchase.quoteId ?? null,
      purchase.status,
      purchase.createdAt,
      purchase.completedAt ?? null
    );
    return purchase;
  }
  async findById(id: BusinessId): Promise<Purchase | null> {
    const row = this.p.db.prepare("SELECT * FROM business_purchases WHERE id = ?").get(id);
    return row ? mapPurchase(row as Row) : null;
  }
  async findByQuoteId(quoteId: BusinessId): Promise<Purchase | null> {
    const row = this.p.db.prepare("SELECT * FROM business_purchases WHERE quote_id = ?").get(quoteId);
    return row ? mapPurchase(row as Row) : null;
  }
  async listBySubject(subject: SubjectReference, options: { limit?: number; cursor?: string } = {}): Promise<PaginatedResult<Purchase>> {
    const cursor = decodeCursor(options.cursor);
    const limit = normalizeLimit(options.limit);
    const rows = cursor
      ? this.p.db.prepare(`
          SELECT * FROM business_purchases
          WHERE subject_type = ? AND subject_id = ?
            AND (created_at < ? OR (created_at = ? AND id < ?))
          ORDER BY created_at DESC, id DESC
          LIMIT ?
        `).all(subject.type, subject.id, cursor.value, cursor.value, cursor.id, limit + 1)
      : this.p.db.prepare(`
      SELECT * FROM business_purchases
      WHERE subject_type = ? AND subject_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `).all(subject.type, subject.id, limit + 1);
    return pageFromRows(rows as Row[], limit, mapPurchase, (purchase) => encodeCursor(purchase.createdAt, purchase.id));
  }
  async updateStatus(id: BusinessId, status: Purchase["status"], completedAt?: string): Promise<Purchase> {
    this.p.db.prepare("UPDATE business_purchases SET status = ?, completed_at = ? WHERE id = ?").run(status, completedAt ?? null, id);
    return mapPurchase(this.p.db.prepare("SELECT * FROM business_purchases WHERE id = ?").get(id) as Row);
  }
}

class SQLitePlanRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Plan, "id" | "createdAt">): Promise<Plan> {
    const plan = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_plans (id, key, group_key, display_name, price_currency_id, price_amount, duration_days, grants_json, policies_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      plan.id,
      plan.key,
      plan.groupKey ?? null,
      plan.displayName,
      plan.priceCurrencyId ?? null,
      plan.priceAmount ?? null,
      plan.durationDays ?? null,
      JSON.stringify(plan.grants),
      stringifyPolicySet(plan.policies),
      plan.createdAt
    );
    return plan;
  }
  async findById(id: BusinessId): Promise<Plan | null> {
    const row = this.p.db.prepare("SELECT * FROM business_plans WHERE id = ?").get(id);
    return row ? mapPlan(row as Row) : null;
  }
  async list(): Promise<Plan[]> {
    return (this.p.db.prepare("SELECT * FROM business_plans ORDER BY created_at DESC").all() as Row[]).map(mapPlan);
  }
}

class SQLiteSubscriptionRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Subscription, "id">): Promise<Subscription> {
    const subscription = { id: randomUUID(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_subscriptions (id, subject_type, subject_id, plan_id, status, starts_at, expires_at, cancel_at_period_end, cancelled_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      subscription.id,
      subscription.subject.type,
      subscription.subject.id,
      subscription.planId,
      subscription.status,
      subscription.startsAt,
      subscription.expiresAt ?? null,
      subscription.cancelAtPeriodEnd ? 1 : 0,
      subscription.cancelledAt ?? null
    );
    return subscription;
  }
  async findById(id: BusinessId): Promise<Subscription | null> {
    const row = this.p.db.prepare("SELECT * FROM business_subscriptions WHERE id = ?").get(id);
    return row ? mapSubscription(row as Row) : null;
  }
  async listBySubject(subject: SubjectReference, options: { limit?: number; cursor?: string } = {}): Promise<PaginatedResult<Subscription>> {
    const cursor = decodeCursor(options.cursor);
    const limit = normalizeLimit(options.limit);
    const rows = cursor
      ? this.p.db.prepare(`
          SELECT * FROM business_subscriptions
          WHERE subject_type = ? AND subject_id = ?
            AND (starts_at < ? OR (starts_at = ? AND id < ?))
          ORDER BY starts_at DESC, id DESC
          LIMIT ?
        `).all(subject.type, subject.id, cursor.value, cursor.value, cursor.id, limit + 1)
      : this.p.db.prepare(`
          SELECT * FROM business_subscriptions
          WHERE subject_type = ? AND subject_id = ?
          ORDER BY starts_at DESC, id DESC
          LIMIT ?
        `).all(subject.type, subject.id, limit + 1);
    return pageFromRows(rows as Row[], limit, mapSubscription, (subscription) => encodeCursor(subscription.startsAt, subscription.id));
  }
  async listActiveBySubject(subject: SubjectReference): Promise<Subscription[]> {
    return (this.p.db.prepare(`
      SELECT * FROM business_subscriptions
      WHERE subject_type = ? AND subject_id = ? AND status = 'active'
      ORDER BY starts_at DESC
    `).all(subject.type, subject.id) as Row[]).map(mapSubscription);
  }
  async listActiveExpired(expiresBefore: string, limit = 100): Promise<Subscription[]> {
    return (this.p.db.prepare(`
      SELECT * FROM business_subscriptions
      WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?
      ORDER BY expires_at
      LIMIT ?
    `).all(expiresBefore, normalizeLimit(limit)) as Row[]).map(mapSubscription);
  }
  async update(input: {
    id: BusinessId;
    status?: Subscription["status"];
    startsAt?: string;
    expiresAt?: string | null;
    cancelAtPeriodEnd?: boolean;
    cancelledAt?: string | null;
  }): Promise<Subscription> {
    const current = await this.findById(input.id);
    if (!current) throw new Error("subscription_not_found");
    const cancelAtPeriodEnd = input.cancelAtPeriodEnd ?? current.cancelAtPeriodEnd;
    const expiresAt = input.expiresAt === undefined ? current.expiresAt ?? null : input.expiresAt;
    const cancelledAt = input.cancelledAt === undefined ? current.cancelledAt ?? null : input.cancelledAt;
    this.p.db.prepare(`
      UPDATE business_subscriptions
      SET status = ?, starts_at = ?, expires_at = ?, cancel_at_period_end = ?, cancelled_at = ?
      WHERE id = ?
    `).run(
      input.status ?? current.status,
      input.startsAt ?? current.startsAt,
      expiresAt,
      cancelAtPeriodEnd ? 1 : 0,
      cancelledAt,
      input.id
    );
    return mapSubscription(this.p.db.prepare("SELECT * FROM business_subscriptions WHERE id = ?").get(input.id) as Row);
  }
}

class SQLiteCouponRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Coupon, "id" | "redeemedCount" | "createdAt">): Promise<Coupon> {
    const coupon = { id: randomUUID(), redeemedCount: 0, createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_coupons (id, code, effects_json, max_redemptions, redeemed_count, expires_at, policies_json, created_at, disabled_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      coupon.id,
      coupon.code,
      JSON.stringify(coupon.effects),
      coupon.maxRedemptions ?? null,
      coupon.redeemedCount,
      coupon.expiresAt ?? null,
      stringifyPolicySet(coupon.policies),
      coupon.createdAt,
      coupon.disabledAt ?? null
    );
    return coupon;
  }
  async findByCode(code: string): Promise<Coupon | null> {
    const row = this.p.db.prepare("SELECT * FROM business_coupons WHERE code = ?").get(code);
    return row ? mapCoupon(row as Row) : null;
  }
  async countRedemptions(input: { couponId: BusinessId; subject?: SubjectReference }): Promise<number> {
    const row = input.subject
      ? this.p.db.prepare(`
          SELECT COUNT(*) AS count FROM business_coupon_redemptions
          WHERE coupon_id = ? AND subject_type = ? AND subject_id = ?
        `).get(input.couponId, input.subject.type, input.subject.id)
      : this.p.db.prepare("SELECT COUNT(*) AS count FROM business_coupon_redemptions WHERE coupon_id = ?").get(input.couponId);
    return Number((row as { count: number }).count);
  }
  async incrementRedemption(id: BusinessId): Promise<Coupon> {
    this.p.db.prepare("UPDATE business_coupons SET redeemed_count = redeemed_count + 1 WHERE id = ?").run(id);
    return mapCoupon(this.p.db.prepare("SELECT * FROM business_coupons WHERE id = ?").get(id) as Row);
  }
  async recordRedemption(couponId: BusinessId, subject: SubjectReference): Promise<CouponRedemption> {
    const redemption = { id: randomUUID(), couponId, subject, createdAt: now() };
    this.p.db.prepare(`
      INSERT INTO business_coupon_redemptions (id, coupon_id, subject_type, subject_id, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(redemption.id, redemption.couponId, redemption.subject.type, redemption.subject.id, redemption.createdAt);
    return redemption;
  }
}

class SQLiteGiftCardRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<GiftCard, "id" | "createdAt" | "redeemedAt">): Promise<GiftCard> {
    const giftCard = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_gift_cards (id, code, coupon_id, prepaid_value, policies_json, created_at, redeemed_at)
      VALUES (?, ?, ?, ?, ?, ?, NULL)
    `).run(giftCard.id, giftCard.code, giftCard.couponId, giftCard.prepaidValue ?? null, stringifyPolicySet(giftCard.policies), giftCard.createdAt);
    return giftCard;
  }
  async findByCode(code: string): Promise<GiftCard | null> {
    const row = this.p.db.prepare("SELECT * FROM business_gift_cards WHERE code = ?").get(code);
    return row ? mapGiftCard(row as Row) : null;
  }
  async markRedeemed(id: BusinessId, redeemedAt = now()): Promise<GiftCard> {
    this.p.db.prepare("UPDATE business_gift_cards SET redeemed_at = ? WHERE id = ?").run(redeemedAt, id);
    return mapGiftCard(this.p.db.prepare("SELECT * FROM business_gift_cards WHERE id = ?").get(id) as Row);
  }
}

class SQLiteIdempotencyRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async find(scope: string, key: string): Promise<IdempotencyRecord | null> {
    const row = this.p.db.prepare("SELECT * FROM business_idempotency WHERE scope = ? AND key = ?").get(scope, key);
    return row ? mapIdempotency(row as Row) : null;
  }
  async create(input: Pick<IdempotencyRecord, "scope" | "key" | "status">): Promise<IdempotencyRecord> {
    const record: IdempotencyRecord = { ...input, createdAt: now() };
    this.p.db.prepare(`
      INSERT INTO business_idempotency (scope, key, status, response_json, created_at, completed_at)
      VALUES (?, ?, ?, NULL, ?, NULL)
    `).run(record.scope, record.key, record.status, record.createdAt);
    return record;
  }
  async complete(scope: string, key: string, responseJson: string): Promise<IdempotencyRecord> {
    const completedAt = now();
    this.p.db.prepare(`
      UPDATE business_idempotency SET status = 'completed', response_json = ?, completed_at = ?
      WHERE scope = ? AND key = ?
    `).run(responseJson, completedAt, scope, key);
    return mapIdempotency(this.p.db.prepare("SELECT * FROM business_idempotency WHERE scope = ? AND key = ?").get(scope, key) as Row);
  }
}

class SQLiteBusinessOutboxRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async append(input: Omit<BusinessOutboxEvent, "id" | "createdAt" | "dispatchedAt">): Promise<BusinessOutboxEvent> {
    const event: BusinessOutboxEvent = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare(`
      INSERT INTO business_outbox (id, type, payload_json, actor_type, actor_id, created_at, dispatched_at)
      VALUES (?, ?, ?, ?, ?, ?, NULL)
    `).run(event.id, event.type, JSON.stringify(event.payload), event.actor?.type ?? null, event.actor?.id ?? null, event.createdAt);
    return event;
  }
  async listPending(limit = 100): Promise<BusinessOutboxEvent[]> {
    return (this.p.db.prepare(`
      SELECT * FROM business_outbox WHERE dispatched_at IS NULL ORDER BY created_at LIMIT ?
    `).all(limit) as Row[]).map(mapOutboxEvent);
  }
  async markDispatched(id: BusinessId, dispatchedAt = now()): Promise<void> {
    this.p.db.prepare("UPDATE business_outbox SET dispatched_at = ? WHERE id = ?").run(dispatchedAt, id);
  }
  async countPending(): Promise<number> {
    const row = this.p.db.prepare("SELECT COUNT(*) AS count FROM business_outbox WHERE dispatched_at IS NULL").get();
    return Number((row as { count: number }).count);
  }
}

class SQLiteBusinessReadModelRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async balancesByOwner(owner: SubjectReference): Promise<Balance[]> {
    return (this.p.db.prepare(`
      SELECT b.wallet_id, b.currency_id, b.amount
      FROM business_balances b
      JOIN business_wallets w ON w.id = b.wallet_id
      WHERE w.owner_type = ? AND w.owner_id = ?
      ORDER BY b.currency_id
    `).all(owner.type, owner.id) as Row[]).map(mapBalance);
  }
  async activeEntitlements(subject: SubjectReference): Promise<Entitlement[]> {
    return (this.p.db.prepare(`
      SELECT * FROM business_entitlements
      WHERE subject_type = ? AND subject_id = ? AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY created_at DESC
    `).all(subject.type, subject.id, now()) as Row[]).map(mapEntitlement);
  }
  async activeSubscriptions(subject: SubjectReference): Promise<Subscription[]> {
    return (this.p.db.prepare(`
      SELECT * FROM business_subscriptions
      WHERE subject_type = ? AND subject_id = ? AND status = 'active'
        AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY starts_at DESC
    `).all(subject.type, subject.id, now()) as Row[]).map(mapSubscription);
  }
  async couponStats(couponId: BusinessId): Promise<{ couponId: BusinessId; redemptions: number }> {
    const row = this.p.db.prepare("SELECT COUNT(*) AS count FROM business_coupon_redemptions WHERE coupon_id = ?").get(couponId);
    return { couponId, redemptions: Number((row as { count: number }).count) };
  }
  async diagnostics(): Promise<BusinessDiagnosticsSnapshot> {
    const recent = this.p.db.prepare("SELECT COUNT(*) AS count FROM business_ledger_transactions").get() as { count: number };
    const openQuotes = this.p.db.prepare("SELECT COUNT(*) AS count FROM business_quotes WHERE status = 'open'").get() as { count: number };
    const expiredOpenQuotes = this.p.db.prepare("SELECT COUNT(*) AS count FROM business_quotes WHERE status = 'open' AND expires_at <= ?").get(now()) as { count: number };
    const paymentRequiredPurchases = this.p.db.prepare("SELECT COUNT(*) AS count FROM business_purchases WHERE status = 'payment_required'").get() as { count: number };
    const denials = this.p.db.prepare(`
      SELECT json_extract(payload_json, '$.action') AS action, COUNT(*) AS count
      FROM business_outbox
      WHERE type = 'business.policy.denied'
      GROUP BY action
    `).all() as Array<{ action: string | null; count: number }>;
    return {
      outboxPending: await this.p.outbox.countPending(),
      recentLedgerTransactions: Number(recent.count),
      openQuotes: Number(openQuotes.count),
      expiredOpenQuotes: Number(expiredOpenQuotes.count),
      paymentRequiredPurchases: Number(paymentRequiredPurchases.count),
      policyDenialsByAction: Object.fromEntries(denials.map((row) => [row.action ?? "unknown", Number(row.count)]))
    };
  }
}

type Row = Record<string, any>;
const now = () => new Date().toISOString();
const normalizeLimit = (limit: number | undefined): number => {
  if (!Number.isInteger(limit) || limit === undefined || limit < 1) return 100;
  return Math.min(limit, 500);
};
const encodeCursor = (value: string, id: string): string => Buffer.from(JSON.stringify({ value, id })).toString("base64url");
const decodeCursor = (cursor: string | undefined): { value: string; id: string } | undefined => {
  if (!cursor) return undefined;
  try {
    const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { value?: unknown; id?: unknown };
    if (typeof decoded.value !== "string" || typeof decoded.id !== "string") return undefined;
    return { value: decoded.value, id: decoded.id };
  } catch {
    return undefined;
  }
};
const pageFromRows = <TItem>(
  rows: Row[],
  limit: number,
  map: (row: Row) => TItem,
  cursorFor: (item: TItem) => string
): PaginatedResult<TItem> => {
  const mapped = rows.slice(0, limit).map(map);
  return {
    items: mapped,
    nextCursor: rows.length > limit && mapped.length > 0 ? cursorFor(mapped[mapped.length - 1]!) : undefined
  };
};
const parseGrants = (row: Row): Grant[] => JSON.parse(row.grants_json);
const parseAcquisitionOptions = (row: Row): AcquisitionOption[] | undefined => row.acquisition_options_json ? JSON.parse(row.acquisition_options_json) : undefined;
const parseAcquisitionRequirements = (row: Row): AcquisitionRequirement[] => JSON.parse(row.requirements_json);
const parseQuoteAmounts = (row: Row): QuoteAmount[] => JSON.parse(row.amounts_json);
const parsePolicySet = (row: Row): BusinessPolicySet | undefined => row.policies_json ? JSON.parse(row.policies_json) : undefined;
const stringifyPolicySet = (policies: BusinessPolicySet | undefined): string | null => policies ? JSON.stringify(policies) : null;
const subjectFromRow = (row: Row, prefix: "subject" | "owner" | "actor"): SubjectReference => ({ type: row[`${prefix}_type`] ?? "user", id: row[`${prefix}_id`] });
const optionalSubjectFromRow = (row: Row, prefix: "actor"): SubjectReference | undefined => row[`${prefix}_id`] ? subjectFromRow(row, prefix) : undefined;
const mapCurrency = (row: Row): Currency => ({ id: row.id, code: row.code, displayName: row.display_name, decimals: row.decimals, transferable: Boolean(row.transferable), createdAt: row.created_at });
const mapWallet = (row: Row): Wallet => ({ id: row.id, owner: subjectFromRow(row, "owner"), createdAt: row.created_at });
const mapBalance = (row: Row): Balance => ({ walletId: row.wallet_id, currencyId: row.currency_id, amount: row.amount });
const mapLedgerTransaction = (row: Row): LedgerTransaction => ({ id: row.id, reason: row.reason, idempotencyKey: row.idempotency_key ?? undefined, referenceType: row.reference_type ?? undefined, referenceId: row.reference_id ?? undefined, createdAt: row.created_at });
const mapLedgerEntry = (row: Row): LedgerEntry => ({ id: row.id, transactionId: row.transaction_id, walletId: row.wallet_id, currencyId: row.currency_id, amount: row.amount, createdAt: row.created_at });
const mapInventoryDefinition = (row: Row): InventoryItemDefinition => ({ id: row.id, key: row.key, displayName: row.display_name, stackable: Boolean(row.stackable), metadata: JSON.parse(row.metadata_json), createdAt: row.created_at });
const mapInventoryItem = (row: Row): InventoryItemInstance => ({ id: row.id, definitionId: row.definition_id, owner: subjectFromRow(row, "owner"), quantity: row.quantity, metadata: JSON.parse(row.metadata_json), createdAt: row.created_at, revokedAt: row.revoked_at ?? undefined });
const mapEntitlement = (row: Row): Entitlement => ({ id: row.id, key: row.key, subject: subjectFromRow(row, "subject"), expiresAt: row.expires_at ?? undefined, createdAt: row.created_at, revokedAt: row.revoked_at ?? undefined });
const mapProduct = (row: Row): Product => ({ id: row.id, key: row.key, displayName: row.display_name, grants: parseGrants(row), acquisitionOptions: parseAcquisitionOptions(row), policies: parsePolicySet(row), createdAt: row.created_at });
const mapPrice = (row: Row): Price => ({ id: row.id, key: row.key, currencyCode: row.currency_code, amount: row.amount, decimals: row.decimals, active: Boolean(row.active), createdAt: row.created_at });
const mapQuote = (row: Row): Quote => ({ id: row.id, subject: subjectFromRow(row, "subject"), productId: row.product_id, optionKey: row.option_key, requirements: parseAcquisitionRequirements(row), amounts: parseQuoteAmounts(row), status: row.status, expiresAt: row.expires_at, createdAt: row.created_at });
const mapPurchase = (row: Row): Purchase => ({ id: row.id, subject: subjectFromRow(row, "subject"), productId: row.product_id, optionKey: row.option_key, quoteId: row.quote_id ?? undefined, status: row.status, createdAt: row.created_at, completedAt: row.completed_at ?? undefined });
const mapPlan = (row: Row): Plan => ({ id: row.id, key: row.key, groupKey: row.group_key ?? undefined, displayName: row.display_name, priceCurrencyId: row.price_currency_id ?? undefined, priceAmount: row.price_amount ?? undefined, durationDays: row.duration_days ?? undefined, grants: parseGrants(row), policies: parsePolicySet(row), createdAt: row.created_at });
const mapSubscription = (row: Row): Subscription => ({ id: row.id, subject: subjectFromRow(row, "subject"), planId: row.plan_id, status: row.status, startsAt: row.starts_at, expiresAt: row.expires_at ?? undefined, cancelAtPeriodEnd: Boolean(row.cancel_at_period_end), cancelledAt: row.cancelled_at ?? undefined });
const mapCoupon = (row: Row): Coupon => ({ id: row.id, code: row.code, effects: JSON.parse(row.effects_json), maxRedemptions: row.max_redemptions ?? undefined, redeemedCount: row.redeemed_count, expiresAt: row.expires_at ?? undefined, policies: parsePolicySet(row), createdAt: row.created_at, disabledAt: row.disabled_at ?? undefined });
const mapGiftCard = (row: Row): GiftCard => ({ id: row.id, code: row.code, couponId: row.coupon_id, prepaidValue: row.prepaid_value ?? undefined, policies: parsePolicySet(row), createdAt: row.created_at, redeemedAt: row.redeemed_at ?? undefined });
const mapIdempotency = (row: Row): IdempotencyRecord => ({ scope: row.scope, key: row.key, status: row.status, responseJson: row.response_json ?? undefined, createdAt: row.created_at, completedAt: row.completed_at ?? undefined });
const mapOutboxEvent = (row: Row): BusinessOutboxEvent => ({ id: row.id, type: row.type, payload: JSON.parse(row.payload_json), actor: optionalSubjectFromRow(row, "actor"), createdAt: row.created_at, dispatchedAt: row.dispatched_at ?? undefined });
