import type { EventBus } from "foundation-core";
import type { BusinessRepositories } from "./repositories.js";
import { BusinessPolicyRegistry, type BusinessPolicyAction, type BusinessPolicyTarget } from "./policies.js";
import type {
  BusinessId,
  Coupon,
  Currency,
  Entitlement,
  GiftCard,
  Grant,
  InventoryItemDefinition,
  InventoryItemInstance,
  Plan,
  Product,
  Subscription,
  Wallet
} from "./types.js";

export class BusinessError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

export class CurrencyService {
  constructor(private readonly repos: BusinessRepositories, private readonly events: EventBus) {}

  async create(input: { code: string; displayName: string; decimals: number; transferable?: boolean }): Promise<Currency> {
    const currency = await this.repos.currencies.create({
      code: input.code,
      displayName: input.displayName,
      decimals: input.decimals,
      transferable: input.transferable ?? true
    });
    await this.events.emit("currency.created", { currencyId: currency.id, code: currency.code });
    return currency;
  }

  list(): Promise<Currency[]> {
    return this.repos.currencies.list();
  }
}

export class WalletService {
  constructor(private readonly repos: BusinessRepositories, private readonly events: EventBus) {}

  async create(ownerId: string): Promise<Wallet> {
    const wallet = await this.repos.wallets.create(ownerId);
    await this.events.emit("wallet.created", { walletId: wallet.id }, { actorId: ownerId });
    return wallet;
  }

  list(ownerId: string): Promise<Wallet[]> {
    return this.repos.wallets.listByOwner(ownerId);
  }

  balances(walletId: BusinessId) {
    return this.repos.ledger.listBalances(walletId);
  }
}

export class LedgerService {
  constructor(private readonly repos: BusinessRepositories, private readonly events: EventBus) {}

  async transact(input: {
    reason: string;
    referenceType?: string;
    referenceId?: string;
    entries: Array<{ walletId: BusinessId; currencyId: BusinessId; amount: string }>;
    actorId?: string;
  }) {
    if (input.entries.length === 0) {
      throw new BusinessError("Ledger transaction requires at least one entry", "ledger_empty");
    }

    const result = await this.repos.ledger.transact({
      transaction: {
        reason: input.reason,
        referenceType: input.referenceType,
        referenceId: input.referenceId
      },
      entries: input.entries
    });
    await this.events.emit(
      "ledger.transaction.created",
      { transactionId: result.transaction.id, entries: result.entries },
      { actorId: input.actorId }
    );
    return result;
  }
}

export class InventoryService {
  constructor(private readonly repos: BusinessRepositories, private readonly events: EventBus) {}

  async createDefinition(input: Omit<InventoryItemDefinition, "id" | "createdAt">): Promise<InventoryItemDefinition> {
    return this.repos.inventory.createDefinition(input);
  }

  async grant(ownerId: string, definitionId: BusinessId, quantity = 1, metadata: Record<string, unknown> = {}): Promise<InventoryItemInstance> {
    const item = await this.repos.inventory.grant({
      ownerId,
      definitionId,
      quantity,
      metadata,
      revokedAt: undefined
    });
    await this.events.emit("inventory.item.granted", { itemId: item.id, definitionId }, { actorId: ownerId });
    return item;
  }

  list(ownerId: string): Promise<InventoryItemInstance[]> {
    return this.repos.inventory.listByOwner(ownerId);
  }
}

export class EntitlementService {
  constructor(private readonly repos: BusinessRepositories, private readonly events: EventBus) {}

  async grant(subjectId: string, key: string, expiresAt?: string): Promise<Entitlement> {
    const entitlement = await this.repos.entitlements.grant({ subjectId, key, expiresAt, revokedAt: undefined });
    await this.events.emit("entitlement.granted", { entitlementId: entitlement.id, key }, { actorId: subjectId });
    return entitlement;
  }

  list(subjectId: string): Promise<Entitlement[]> {
    return this.repos.entitlements.listBySubject(subjectId);
  }
}

export class GrantService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly ledger: LedgerService,
    private readonly inventory: InventoryService,
    private readonly entitlements: EntitlementService
  ) {}

  async apply(subjectId: string, grants: Grant[], context: { referenceType: string; referenceId: string }): Promise<void> {
    let wallet = (await this.repos.wallets.listByOwner(subjectId))[0];
    if (!wallet && grants.some((grant) => grant.type === "currency")) {
      wallet = await this.repos.wallets.create(subjectId);
    }

    const ledgerEntries = grants
      .filter((grant): grant is Extract<Grant, { type: "currency" }> => grant.type === "currency")
      .map((grant) => ({
        walletId: grant.walletId ?? wallet.id,
        currencyId: grant.currencyId,
        amount: grant.amount
      }));

    if (ledgerEntries.length) {
      await this.ledger.transact({
        reason: "grant",
        referenceType: context.referenceType,
        referenceId: context.referenceId,
        entries: ledgerEntries,
        actorId: subjectId
      });
    }

    for (const grant of grants) {
      if (grant.type === "inventory") {
        await this.inventory.grant(subjectId, grant.definitionId, grant.quantity ?? 1, grant.metadata ?? {});
      }
      if (grant.type === "entitlement") {
        const expiresAt = grant.expiresAt ?? (grant.durationDays ? addDays(new Date(), grant.durationDays).toISOString() : undefined);
        await this.entitlements.grant(subjectId, grant.key, expiresAt);
      }
    }
  }
}

export class ProductService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly grants: GrantService,
    private readonly events: EventBus,
    private readonly policies: BusinessPolicyRegistry
  ) {}

  async create(input: Omit<Product, "id" | "createdAt">): Promise<Product> {
    return this.repos.products.create(input);
  }

  list(): Promise<Product[]> {
    return this.repos.products.list();
  }

  async grantProduct(subjectId: string, productId: BusinessId): Promise<Product> {
    const product = await this.repos.products.findById(productId);
    if (!product) throw new BusinessError("Product not found", "product_not_found");
    await assertBusinessPolicies({
      action: "product.grant",
      subjectId,
      target: { type: "product", value: product },
      repos: this.repos,
      policies: this.policies,
      events: this.events
    });
    await this.grants.apply(subjectId, product.grants, { referenceType: "product", referenceId: product.id });
    await this.events.emit("product.granted", { productId }, { actorId: subjectId });
    return product;
  }
}

export class SubscriptionService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly grants: GrantService,
    private readonly events: EventBus,
    private readonly policies: BusinessPolicyRegistry
  ) {}

  async createPlan(input: Omit<Plan, "id" | "createdAt">): Promise<Plan> {
    return this.repos.plans.create(input);
  }

  plans(): Promise<Plan[]> {
    return this.repos.plans.list();
  }

  async create(subjectId: string, planId: BusinessId): Promise<Subscription> {
    const plan = await this.repos.plans.findById(planId);
    if (!plan) throw new BusinessError("Plan not found", "plan_not_found");
    await assertBusinessPolicies({
      action: "plan.subscribe",
      subjectId,
      target: { type: "plan", value: plan },
      repos: this.repos,
      policies: this.policies,
      events: this.events
    });
    const startsAt = new Date().toISOString();
    const expiresAt = plan.durationDays ? addDays(new Date(), plan.durationDays).toISOString() : undefined;
    const subscription = await this.repos.subscriptions.create({
      subjectId,
      planId,
      status: "active",
      startsAt,
      expiresAt
    });
    await this.grants.apply(subjectId, plan.grants, { referenceType: "subscription", referenceId: subscription.id });
    await this.events.emit("subscription.created", { subscriptionId: subscription.id }, { actorId: subjectId });
    return subscription;
  }

  list(subjectId: string): Promise<Subscription[]> {
    return this.repos.subscriptions.listBySubject(subjectId);
  }
}

export class CouponService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly grants: GrantService,
    private readonly events: EventBus,
    private readonly policies: BusinessPolicyRegistry
  ) {}

  async create(input: Omit<Coupon, "id" | "redeemedCount" | "createdAt">): Promise<Coupon> {
    return this.repos.coupons.create(input);
  }

  async redeem(subjectId: string, code: string): Promise<Coupon> {
    const coupon = await this.repos.coupons.findByCode(code);
    if (!coupon || coupon.disabledAt || (coupon.expiresAt && coupon.expiresAt <= new Date().toISOString())) {
      throw new BusinessError("Coupon is not redeemable", "coupon_not_redeemable");
    }
    if (coupon.maxRedemptions !== undefined && coupon.redeemedCount >= coupon.maxRedemptions) {
      throw new BusinessError("Coupon redemption limit reached", "coupon_limit_reached");
    }
    await assertBusinessPolicies({
      action: "coupon.redeem",
      subjectId,
      target: { type: "coupon", value: coupon },
      repos: this.repos,
      policies: this.policies,
      events: this.events
    });

    await this.repos.coupons.recordRedemption(coupon.id, subjectId);
    const updated = await this.repos.coupons.incrementRedemption(coupon.id);
    for (const effect of coupon.effects) {
      if (effect.type === "grant") {
        await this.grants.apply(subjectId, effect.grants, { referenceType: "coupon", referenceId: coupon.id });
      }
    }
    await this.events.emit("coupon.redeemed", { couponId: coupon.id, code }, { actorId: subjectId });
    return updated;
  }
}

export class GiftCardService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly coupons: CouponService,
    private readonly events: EventBus,
    private readonly policies: BusinessPolicyRegistry
  ) {}

  async create(input: Omit<GiftCard, "id" | "createdAt" | "redeemedAt">): Promise<GiftCard> {
    return this.repos.giftCards.create(input);
  }

  async redeem(subjectId: string, code: string): Promise<GiftCard> {
    const giftCard = await this.repos.giftCards.findByCode(code);
    if (!giftCard || giftCard.redeemedAt) throw new BusinessError("Gift card is not redeemable", "gift_card_not_redeemable");
    await assertBusinessPolicies({
      action: "gift_card.redeem",
      subjectId,
      target: { type: "gift_card", value: giftCard },
      repos: this.repos,
      policies: this.policies,
      events: this.events
    });
    await this.coupons.redeem(subjectId, code);
    const redeemed = await this.repos.giftCards.markRedeemed(giftCard.id);
    await this.events.emit("gift_card.redeemed", { giftCardId: giftCard.id }, { actorId: subjectId });
    return redeemed;
  }
}

export interface BusinessServices {
  policies: BusinessPolicyRegistry;
  currencies: CurrencyService;
  wallets: WalletService;
  ledger: LedgerService;
  inventory: InventoryService;
  entitlements: EntitlementService;
  grants: GrantService;
  products: ProductService;
  subscriptions: SubscriptionService;
  coupons: CouponService;
  giftCards: GiftCardService;
}

export interface CreateBusinessServicesOptions {
  policies?: BusinessPolicyRegistry;
}

export function createBusinessServices(repos: BusinessRepositories, events: EventBus, options: CreateBusinessServicesOptions = {}): BusinessServices {
  const policies = options.policies ?? new BusinessPolicyRegistry();
  const ledger = new LedgerService(repos, events);
  const inventory = new InventoryService(repos, events);
  const entitlements = new EntitlementService(repos, events);
  const grants = new GrantService(repos, ledger, inventory, entitlements);
  const coupons = new CouponService(repos, grants, events, policies);
  return {
    policies,
    currencies: new CurrencyService(repos, events),
    wallets: new WalletService(repos, events),
    ledger,
    inventory,
    entitlements,
    grants,
    products: new ProductService(repos, grants, events, policies),
    subscriptions: new SubscriptionService(repos, grants, events, policies),
    coupons,
    giftCards: new GiftCardService(repos, coupons, events, policies)
  };
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

async function assertBusinessPolicies(input: {
  action: BusinessPolicyAction;
  subjectId: string;
  target: BusinessPolicyTarget;
  repos: BusinessRepositories;
  policies: BusinessPolicyRegistry;
  events: EventBus;
}): Promise<void> {
  const result = await input.policies.evaluate(input.target.value.policies, {
    action: input.action,
    subjectId: input.subjectId,
    target: input.target,
    repositories: input.repos,
    now: new Date()
  });

  if (result.allowed) {
    return;
  }

  await input.events.emit(
    "business.policy.denied",
    {
      action: input.action,
      targetType: input.target.type,
      targetId: input.target.value.id,
      policyName: result.policyName,
      reason: result.reason
    },
    { actorId: input.subjectId }
  );

  throw new BusinessError(result.publicMessage ?? "Business policy denied", result.reason);
}
