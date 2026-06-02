import { randomUUID } from "node:crypto";
import Database, { type Database as SQLiteDatabase } from "better-sqlite3";
import type { BusinessRepositories } from "../../core/repositories.js";
import type {
  Balance,
  BusinessId,
  BusinessPolicySet,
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
} from "../../core/types.js";

export interface SQLiteBusinessOptions {
  path: string;
}

export class SQLiteBusinessPersistence implements BusinessRepositories {
  readonly db: SQLiteDatabase;
  readonly currencies = new SQLiteCurrencyRepository(this);
  readonly wallets = new SQLiteWalletRepository(this);
  readonly ledger = new SQLiteLedgerRepository(this);
  readonly inventory = new SQLiteInventoryRepository(this);
  readonly entitlements = new SQLiteEntitlementRepository(this);
  readonly products = new SQLiteProductRepository(this);
  readonly plans = new SQLitePlanRepository(this);
  readonly subscriptions = new SQLiteSubscriptionRepository(this);
  readonly coupons = new SQLiteCouponRepository(this);
  readonly giftCards = new SQLiteGiftCardRepository(this);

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
        owner_id TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS business_entitlements (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL,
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
        policies_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS business_plans (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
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
        subject_id TEXT NOT NULL,
        plan_id TEXT NOT NULL,
        status TEXT NOT NULL,
        starts_at TEXT NOT NULL,
        expires_at TEXT,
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

      CREATE INDEX IF NOT EXISTS idx_business_wallets_owner ON business_wallets(owner_id);
      CREATE INDEX IF NOT EXISTS idx_business_inventory_owner ON business_inventory_instances(owner_id);
      CREATE INDEX IF NOT EXISTS idx_business_entitlements_subject ON business_entitlements(subject_id);
      CREATE INDEX IF NOT EXISTS idx_business_subscriptions_subject ON business_subscriptions(subject_id);
    `);

    this.ensureColumn("business_products", "policies_json", "TEXT");
    this.ensureColumn("business_plans", "policies_json", "TEXT");
    this.ensureColumn("business_coupons", "policies_json", "TEXT");
    this.ensureColumn("business_gift_cards", "policies_json", "TEXT");
  }

  private ensureColumn(tableName: string, columnName: string, definition: string): void {
    const columns = this.db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === columnName)) {
      this.db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`).run();
    }
  }
}

class SQLiteCurrencyRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Currency, "id" | "createdAt">): Promise<Currency> {
    const currency: Currency = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare("INSERT INTO business_currencies VALUES (?, ?, ?, ?, ?, ?)").run(
      currency.id, currency.code, currency.displayName, currency.decimals, currency.transferable ? 1 : 0, currency.createdAt
    );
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
  async create(ownerId: string): Promise<Wallet> {
    const wallet: Wallet = { id: randomUUID(), ownerId, createdAt: now() };
    this.p.db.prepare("INSERT INTO business_wallets VALUES (?, ?, ?)").run(wallet.id, wallet.ownerId, wallet.createdAt);
    return wallet;
  }
  async findById(id: BusinessId): Promise<Wallet | null> {
    const row = this.p.db.prepare("SELECT * FROM business_wallets WHERE id = ?").get(id);
    return row ? mapWallet(row as Row) : null;
  }
  async listByOwner(ownerId: string): Promise<Wallet[]> {
    return (this.p.db.prepare("SELECT * FROM business_wallets WHERE owner_id = ? ORDER BY created_at").all(ownerId) as Row[]).map(mapWallet);
  }
}

class SQLiteLedgerRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async transact(input: { transaction: Omit<LedgerTransaction, "id" | "createdAt">; entries: Array<Omit<LedgerEntry, "id" | "transactionId" | "createdAt">> }): Promise<{ transaction: LedgerTransaction; entries: LedgerEntry[] }> {
    return this.p.db.transaction(() => {
      const transaction: LedgerTransaction = { id: randomUUID(), createdAt: now(), ...input.transaction };
      this.p.db.prepare("INSERT INTO business_ledger_transactions VALUES (?, ?, ?, ?, ?)").run(
        transaction.id, transaction.reason, transaction.referenceType ?? null, transaction.referenceId ?? null, transaction.createdAt
      );
      const entries: LedgerEntry[] = [];
      for (const raw of input.entries) {
        const entry: LedgerEntry = { id: randomUUID(), transactionId: transaction.id, createdAt: now(), ...raw };
        this.p.db.prepare("INSERT INTO business_ledger_entries VALUES (?, ?, ?, ?, ?, ?)").run(
          entry.id, entry.transactionId, entry.walletId, entry.currencyId, entry.amount, entry.createdAt
        );
        const current = this.p.db.prepare("SELECT amount FROM business_balances WHERE wallet_id = ? AND currency_id = ?").get(entry.walletId, entry.currencyId) as { amount: string } | undefined;
        const next = (BigInt(current?.amount ?? "0") + BigInt(entry.amount)).toString();
        this.p.db.prepare(`
          INSERT INTO business_balances (wallet_id, currency_id, amount)
          VALUES (?, ?, ?)
          ON CONFLICT(wallet_id, currency_id) DO UPDATE SET amount = excluded.amount
        `).run(entry.walletId, entry.currencyId, next);
        entries.push(entry);
      }
      return { transaction, entries };
    })();
  }
  async listTransactions(): Promise<LedgerTransaction[]> {
    return (this.p.db.prepare("SELECT * FROM business_ledger_transactions ORDER BY created_at DESC").all() as Row[]).map(mapLedgerTransaction);
  }
  async listBalances(walletId: BusinessId): Promise<Balance[]> {
    return (this.p.db.prepare("SELECT * FROM business_balances WHERE wallet_id = ?").all(walletId) as Row[]).map((row) => ({
      walletId: row.wallet_id, currencyId: row.currency_id, amount: row.amount
    }));
  }
}

class SQLiteInventoryRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async createDefinition(input: Omit<InventoryItemDefinition, "id" | "createdAt">): Promise<InventoryItemDefinition> {
    const definition = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare("INSERT INTO business_inventory_definitions VALUES (?, ?, ?, ?, ?, ?)").run(
      definition.id, definition.key, definition.displayName, definition.stackable ? 1 : 0, JSON.stringify(definition.metadata), definition.createdAt
    );
    return definition;
  }
  async findDefinitionById(id: BusinessId): Promise<InventoryItemDefinition | null> {
    const row = this.p.db.prepare("SELECT * FROM business_inventory_definitions WHERE id = ?").get(id);
    return row ? mapInventoryDefinition(row as Row) : null;
  }
  async grant(input: Omit<InventoryItemInstance, "id" | "createdAt">): Promise<InventoryItemInstance> {
    const item = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare("INSERT INTO business_inventory_instances VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      item.id, item.definitionId, item.ownerId, item.quantity, JSON.stringify(item.metadata), item.createdAt, item.revokedAt ?? null
    );
    return item;
  }
  async listByOwner(ownerId: string): Promise<InventoryItemInstance[]> {
    return (this.p.db.prepare("SELECT * FROM business_inventory_instances WHERE owner_id = ? AND revoked_at IS NULL").all(ownerId) as Row[]).map(mapInventoryItem);
  }
}

class SQLiteEntitlementRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async grant(input: Omit<Entitlement, "id" | "createdAt">): Promise<Entitlement> {
    const entitlement = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare("INSERT INTO business_entitlements VALUES (?, ?, ?, ?, ?, ?)").run(
      entitlement.id, entitlement.key, entitlement.subjectId, entitlement.expiresAt ?? null, entitlement.createdAt, entitlement.revokedAt ?? null
    );
    return entitlement;
  }
  async listBySubject(subjectId: string): Promise<Entitlement[]> {
    return (this.p.db.prepare("SELECT * FROM business_entitlements WHERE subject_id = ? AND revoked_at IS NULL").all(subjectId) as Row[]).map(mapEntitlement);
  }
  async revoke(id: BusinessId, revokedAt = now()): Promise<void> {
    this.p.db.prepare("UPDATE business_entitlements SET revoked_at = ? WHERE id = ?").run(revokedAt, id);
  }
}

class SQLiteProductRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Product, "id" | "createdAt">): Promise<Product> {
    const product = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare("INSERT INTO business_products VALUES (?, ?, ?, ?, ?, ?)").run(
      product.id, product.key, product.displayName, JSON.stringify(product.grants), stringifyPolicySet(product.policies), product.createdAt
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

class SQLitePlanRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Plan, "id" | "createdAt">): Promise<Plan> {
    const plan = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare("INSERT INTO business_plans VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      plan.id,
      plan.key,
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
    this.p.db.prepare("INSERT INTO business_subscriptions VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      subscription.id, subscription.subjectId, subscription.planId, subscription.status, subscription.startsAt, subscription.expiresAt ?? null, subscription.cancelledAt ?? null
    );
    return subscription;
  }
  async listBySubject(subjectId: string): Promise<Subscription[]> {
    return (this.p.db.prepare("SELECT * FROM business_subscriptions WHERE subject_id = ? ORDER BY starts_at DESC").all(subjectId) as Row[]).map(mapSubscription);
  }
  async updateStatus(id: BusinessId, status: Subscription["status"], cancelledAt?: string): Promise<Subscription> {
    this.p.db.prepare("UPDATE business_subscriptions SET status = ?, cancelled_at = ? WHERE id = ?").run(status, cancelledAt ?? null, id);
    return mapSubscription(this.p.db.prepare("SELECT * FROM business_subscriptions WHERE id = ?").get(id) as Row);
  }
}

class SQLiteCouponRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<Coupon, "id" | "redeemedCount" | "createdAt">): Promise<Coupon> {
    const coupon = { id: randomUUID(), redeemedCount: 0, createdAt: now(), ...input };
    this.p.db.prepare("INSERT INTO business_coupons VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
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
  async countRedemptions(input: { couponId: BusinessId; subjectId?: string }): Promise<number> {
    const row = input.subjectId
      ? this.p.db.prepare("SELECT COUNT(*) AS count FROM business_coupon_redemptions WHERE coupon_id = ? AND subject_id = ?").get(input.couponId, input.subjectId)
      : this.p.db.prepare("SELECT COUNT(*) AS count FROM business_coupon_redemptions WHERE coupon_id = ?").get(input.couponId);
    return Number((row as { count: number }).count);
  }
  async incrementRedemption(id: BusinessId): Promise<Coupon> {
    this.p.db.prepare("UPDATE business_coupons SET redeemed_count = redeemed_count + 1 WHERE id = ?").run(id);
    return mapCoupon(this.p.db.prepare("SELECT * FROM business_coupons WHERE id = ?").get(id) as Row);
  }
  async recordRedemption(couponId: BusinessId, subjectId: string): Promise<CouponRedemption> {
    const redemption = { id: randomUUID(), couponId, subjectId, createdAt: now() };
    this.p.db.prepare("INSERT INTO business_coupon_redemptions VALUES (?, ?, ?, ?)").run(redemption.id, redemption.couponId, redemption.subjectId, redemption.createdAt);
    return redemption;
  }
}

class SQLiteGiftCardRepository {
  constructor(private readonly p: SQLiteBusinessPersistence) {}
  async create(input: Omit<GiftCard, "id" | "createdAt" | "redeemedAt">): Promise<GiftCard> {
    const giftCard = { id: randomUUID(), createdAt: now(), ...input };
    this.p.db.prepare("INSERT INTO business_gift_cards VALUES (?, ?, ?, ?, ?, ?, NULL)").run(
      giftCard.id,
      giftCard.code,
      giftCard.couponId,
      giftCard.prepaidValue ?? null,
      stringifyPolicySet(giftCard.policies),
      giftCard.createdAt
    );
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

type Row = Record<string, any>;
const now = () => new Date().toISOString();
const parseGrants = (row: Row): Grant[] => JSON.parse(row.grants_json);
const parsePolicySet = (row: Row): BusinessPolicySet | undefined => row.policies_json ? JSON.parse(row.policies_json) : undefined;
const stringifyPolicySet = (policies: BusinessPolicySet | undefined): string | null => policies ? JSON.stringify(policies) : null;
const mapCurrency = (row: Row): Currency => ({ id: row.id, code: row.code, displayName: row.display_name, decimals: row.decimals, transferable: Boolean(row.transferable), createdAt: row.created_at });
const mapWallet = (row: Row): Wallet => ({ id: row.id, ownerId: row.owner_id, createdAt: row.created_at });
const mapLedgerTransaction = (row: Row): LedgerTransaction => ({ id: row.id, reason: row.reason, referenceType: row.reference_type ?? undefined, referenceId: row.reference_id ?? undefined, createdAt: row.created_at });
const mapInventoryDefinition = (row: Row): InventoryItemDefinition => ({ id: row.id, key: row.key, displayName: row.display_name, stackable: Boolean(row.stackable), metadata: JSON.parse(row.metadata_json), createdAt: row.created_at });
const mapInventoryItem = (row: Row): InventoryItemInstance => ({ id: row.id, definitionId: row.definition_id, ownerId: row.owner_id, quantity: row.quantity, metadata: JSON.parse(row.metadata_json), createdAt: row.created_at, revokedAt: row.revoked_at ?? undefined });
const mapEntitlement = (row: Row): Entitlement => ({ id: row.id, key: row.key, subjectId: row.subject_id, expiresAt: row.expires_at ?? undefined, createdAt: row.created_at, revokedAt: row.revoked_at ?? undefined });
const mapProduct = (row: Row): Product => ({ id: row.id, key: row.key, displayName: row.display_name, grants: parseGrants(row), policies: parsePolicySet(row), createdAt: row.created_at });
const mapPlan = (row: Row): Plan => ({ id: row.id, key: row.key, displayName: row.display_name, priceCurrencyId: row.price_currency_id ?? undefined, priceAmount: row.price_amount ?? undefined, durationDays: row.duration_days ?? undefined, grants: parseGrants(row), policies: parsePolicySet(row), createdAt: row.created_at });
const mapSubscription = (row: Row): Subscription => ({ id: row.id, subjectId: row.subject_id, planId: row.plan_id, status: row.status, startsAt: row.starts_at, expiresAt: row.expires_at ?? undefined, cancelledAt: row.cancelled_at ?? undefined });
const mapCoupon = (row: Row): Coupon => ({ id: row.id, code: row.code, effects: JSON.parse(row.effects_json), maxRedemptions: row.max_redemptions ?? undefined, redeemedCount: row.redeemed_count, expiresAt: row.expires_at ?? undefined, policies: parsePolicySet(row), createdAt: row.created_at, disabledAt: row.disabled_at ?? undefined });
const mapGiftCard = (row: Row): GiftCard => ({ id: row.id, code: row.code, couponId: row.coupon_id, prepaidValue: row.prepaid_value ?? undefined, policies: parsePolicySet(row), createdAt: row.created_at, redeemedAt: row.redeemed_at ?? undefined });
