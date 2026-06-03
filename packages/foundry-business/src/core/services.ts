import { DomainError } from "foundation-core";
import type { EventBus } from "foundry-events";
import type { FoundryObservability } from "foundry-observability";
import { createOutboxDispatcher, type OutboxDispatcher } from "foundry-events";
import {
  assertCurrencyDecimals,
  assertMinorUnitAmount,
  defaultAmountPolicy,
  type AmountError
} from "./amounts.js";
import {
  createDefaultCouponEffectProcessors,
  CouponEffectProcessorRegistry,
  UnsupportedCouponEffectError
} from "./effects.js";
import { BusinessPolicyRegistry, type BusinessPolicyAction, type BusinessPolicyTarget } from "./policies.js";
import {
  PriceResolutionError,
  RepositoryPriceResolver,
  type PriceResolver,
  type ResolvedPrice
} from "./price-resolution.js";
import type { BusinessRepositories } from "./repositories.js";
import { createStandardBusinessPolicies } from "./standard-policies.js";
import type {
  AmountPolicy,
  AcquisitionOption,
  AcquisitionRequirement,
  BusinessId,
  BusinessOutboxEvent,
  Coupon,
  CursorPagination,
  Currency,
  Entitlement,
  GiftCard,
  Grant,
  InventoryItemDefinition,
  InventoryItemInstance,
  PaginatedResult,
  Plan,
  Price,
  Product,
  ProductPurchaseResult,
  Purchase,
  PurchaseSettlement,
  Quote,
  SubjectReference,
  Subscription,
  Wallet
} from "./types.js";
import {
  StrictWalletResolver,
  WalletResolutionError,
  type WalletResolutionContext,
  type WalletResolver
} from "./wallet-resolution.js";

export class BusinessError extends DomainError {
  constructor(message: string, code: string, statusCode = 400) {
    super(message, code, statusCode);
  }
}

export class CurrencyService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly events: BusinessEventPublisher,
    private readonly amountPolicy: AmountPolicy
  ) {}

  async create(input: { code: string; displayName: string; decimals: number; transferable?: boolean }): Promise<Currency> {
    assertCurrencyDecimals(input.decimals);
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
  constructor(private readonly repos: BusinessRepositories, private readonly events: BusinessEventPublisher) {}

  async create(owner: SubjectReference): Promise<Wallet> {
    const wallet = await this.repos.wallets.create(owner);
    await this.events.emit("wallet.created", { walletId: wallet.id, owner }, owner);
    return wallet;
  }

  list(owner: SubjectReference): Promise<Wallet[]> {
    return this.repos.wallets.listByOwner(owner);
  }

  balances(walletId: BusinessId) {
    return this.repos.ledger.listBalances(walletId);
  }

  balancesByOwner(owner: SubjectReference) {
    return this.repos.readModels.balancesByOwner(owner);
  }
}

export class LedgerService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly events: BusinessEventPublisher,
    private readonly amountPolicy: AmountPolicy,
    private readonly observability: FoundryObservability
  ) {}

  async transact(input: {
    reason: string;
    idempotencyKey?: string;
    referenceType?: string;
    referenceId?: string;
    entries: Array<{ walletId: BusinessId; currencyId: BusinessId; amount: string }>;
    actor?: SubjectReference;
    allowNegativeBalances?: boolean;
  }) {
    return this.repos.transactions.run(async (tx) => {
      if (input.entries.length === 0) {
        throw new BusinessError("Ledger transaction requires at least one entry", "ledger_empty");
      }
      for (const entry of input.entries) {
        assertMinorUnitAmount(entry.amount, this.amountPolicy);
      }

      const span = this.observability.tracer.startSpan("business.ledger.transact", {
        entries: input.entries.length,
        reason: input.reason
      });
      try {
        const result = await tx.ledger.transact({
          transaction: {
            reason: input.reason,
            idempotencyKey: input.idempotencyKey,
            referenceType: input.referenceType,
            referenceId: input.referenceId
          },
          entries: input.entries,
          allowNegativeBalances: input.allowNegativeBalances
        });
        this.observability.metrics.increment("foundry.business.ledger.transactions", 1, { reason: input.reason });
        await this.events.emit(
          "ledger.transaction.created",
          { transactionId: result.transaction.id, entries: result.entries },
          input.actor
        );
        span.end();
        return result;
      } catch (error) {
        span.end(error);
        if (error instanceof Error && error.message === "negative_balance_not_allowed") {
          throw new BusinessError("Negative balance is not allowed", "negative_balance_not_allowed");
        }
        throw error;
      }
    });
  }
}

export class InventoryService {
  constructor(private readonly repos: BusinessRepositories, private readonly events: BusinessEventPublisher) {}

  async createDefinition(input: Omit<InventoryItemDefinition, "id" | "createdAt">): Promise<InventoryItemDefinition> {
    return this.repos.inventory.createDefinition(input);
  }

  async grant(owner: SubjectReference, definitionId: BusinessId, quantity = 1, metadata: Record<string, unknown> = {}): Promise<InventoryItemInstance> {
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new BusinessError("Inventory quantity must be a positive integer", "invalid_inventory_quantity");
    }
    const item = await this.repos.inventory.grant({
      owner,
      definitionId,
      quantity,
      metadata,
      revokedAt: undefined
    });
    await this.events.emit("inventory.item.granted", { itemId: item.id, definitionId, owner }, owner);
    return item;
  }

  list(owner: SubjectReference): Promise<InventoryItemInstance[]> {
    return this.repos.inventory.listByOwner(owner);
  }
}

export class EntitlementService {
  constructor(private readonly repos: BusinessRepositories, private readonly events: BusinessEventPublisher) {}

  async grant(subject: SubjectReference, key: string, expiresAt?: string): Promise<Entitlement> {
    const entitlement = await this.repos.entitlements.grant({ subject, key, expiresAt, revokedAt: undefined });
    await this.events.emit("entitlement.granted", { entitlementId: entitlement.id, key, subject }, subject);
    return entitlement;
  }

  list(subject: SubjectReference): Promise<Entitlement[]> {
    return this.repos.entitlements.listBySubject(subject);
  }
}

export class GrantService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly ledger: LedgerService,
    private readonly inventory: InventoryService,
    private readonly entitlements: EntitlementService,
    private readonly amountPolicy: AmountPolicy,
    private readonly walletResolver: WalletResolver
  ) {}

  async apply(
    subject: SubjectReference,
    grants: Grant[],
    context: { referenceType: string; referenceId: string } & WalletResolutionContext
  ): Promise<void> {
    validateGrants(grants, this.amountPolicy);

    const ledgerEntries = [];
    for (const grant of grants.filter((grant): grant is Extract<Grant, { type: "currency" }> => grant.type === "currency")) {
      try {
        const resolved = await this.walletResolver.resolve({
          subject,
          grant,
          context,
          repositories: this.repos
        });
        ledgerEntries.push({
          walletId: resolved.walletId,
          currencyId: grant.currencyId,
          amount: grant.amount
        });
      } catch (error) {
        if (error instanceof WalletResolutionError) {
          throw new BusinessError(error.message, error.code);
        }
        throw error;
      }
    }

    if (ledgerEntries.length) {
      await this.ledger.transact({
        reason: "grant",
        referenceType: context.referenceType,
        referenceId: context.referenceId,
        entries: ledgerEntries,
        actor: subject
      });
    }

    for (const grant of grants) {
      if (grant.type === "inventory") {
        await this.inventory.grant(subject, grant.definitionId, grant.quantity ?? 1, grant.metadata ?? {});
      }
      if (grant.type === "entitlement") {
        const expiresAt = grant.expiresAt ?? (grant.durationDays ? addDays(new Date(), grant.durationDays).toISOString() : undefined);
        await this.entitlements.grant(subject, grant.key, expiresAt);
      }
    }
  }
}

export class PriceService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly events: BusinessEventPublisher,
    private readonly amountPolicy: AmountPolicy
  ) {}

  async create(input: Omit<Price, "id" | "createdAt">): Promise<Price> {
    assertCurrencyDecimals(input.decimals);
    assertMinorUnitAmount(input.amount, this.amountPolicy);
    const price = await this.repos.prices.create(input);
    await this.events.emit("price.created", { priceId: price.id, key: price.key });
    return price;
  }

  list(): Promise<Price[]> {
    return this.repos.prices.list();
  }
}

export class PurchaseService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly grants: GrantService,
    private readonly events: BusinessEventPublisher,
    private readonly observability: FoundryObservability
  ) {}

  list(subject: SubjectReference, options: CursorPagination = {}): Promise<PaginatedResult<Purchase>> {
    return this.repos.purchases.listBySubject(subject, options);
  }

  quotes(subject: SubjectReference, options: CursorPagination = {}): Promise<PaginatedResult<Quote>> {
    return this.repos.quotes.listBySubject(subject, options);
  }

  async settlePayment(
    quoteId: BusinessId,
    options: { idempotencyKey: string; grantWalletsByCurrencyId?: Record<BusinessId, BusinessId> }
  ): Promise<PurchaseSettlement> {
    if (!options.idempotencyKey) {
      throw new BusinessError("Settlement requires an idempotency key", "settlement_idempotency_key_required");
    }

    return this.repos.transactions.run(async () => {
      return this.runIdempotent(`purchase.settle:${quoteId}`, options.idempotencyKey, async () => {
        const span = this.observability.tracer.startSpan("business.purchase.settle", { quoteId });
        try {
          const quote = await this.repos.quotes.findById(quoteId);
          if (!quote) throw new BusinessError("Quote not found", "quote_not_found");

          if (quote.status === "completed") {
            const existingPurchase = await this.repos.purchases.findByQuoteId(quote.id);
            const product = await this.repos.products.findById(quote.productId);
            if (!existingPurchase || !product) throw new BusinessError("Purchase settlement data is missing", "purchase_settlement_inconsistent");
            span.end();
            return { product, purchase: existingPurchase, quote };
          }

          if (quote.status !== "open") {
            throw new BusinessError("Quote is not open", "quote_not_open");
          }

          if (quote.expiresAt <= new Date().toISOString()) {
            const expired = await this.repos.quotes.updateStatus(quote.id, "expired");
            await this.events.emit("quote.expired", { quoteId: quote.id, productId: quote.productId }, quote.subject);
            throw new BusinessError(`Quote expired at ${expired.expiresAt}`, "quote_expired");
          }

          const purchase = await this.repos.purchases.findByQuoteId(quote.id);
          if (!purchase) throw new BusinessError("Purchase not found for quote", "purchase_not_found");
          if (purchase.status !== "payment_required") {
            throw new BusinessError("Purchase is not waiting for payment", "purchase_not_payment_required");
          }

          const product = await this.repos.products.findById(quote.productId);
          if (!product) throw new BusinessError("Product not found", "product_not_found");

          await this.grants.apply(quote.subject, product.grants, {
            referenceType: "purchase",
            referenceId: purchase.id,
            walletsByCurrencyId: options.grantWalletsByCurrencyId
          });

          const completedAt = new Date().toISOString();
          const completedQuote = await this.repos.quotes.updateStatus(quote.id, "completed");
          const completedPurchase = await this.repos.purchases.updateStatus(purchase.id, "completed", completedAt);
          await this.events.emit("quote.completed", { quoteId: quote.id, purchaseId: purchase.id }, quote.subject);
          await this.events.emit("purchase.completed", { purchaseId: purchase.id, productId: product.id, quoteId: quote.id }, quote.subject);
          await this.events.emit("product.purchased", { productId: product.id, purchaseId: purchase.id, optionKey: purchase.optionKey }, quote.subject);
          this.observability.metrics.increment("foundry.business.purchase.completed", 1, { productId: product.id });
          span.end();
          return { product, purchase: completedPurchase, quote: completedQuote };
        } catch (error) {
          span.end(error);
          throw error;
        }
      });
    });
  }

  async expireOpenQuotes(options: { now?: Date; limit?: number } = {}): Promise<number> {
    return this.repos.transactions.run(async () => {
      const expired = await this.repos.quotes.listOpenExpired((options.now ?? new Date()).toISOString(), options.limit);
      for (const quote of expired) {
        await this.repos.quotes.updateStatus(quote.id, "expired");
        const purchase = await this.repos.purchases.findByQuoteId(quote.id);
        if (purchase?.status === "payment_required") {
          await this.repos.purchases.updateStatus(purchase.id, "cancelled");
          await this.events.emit("purchase.failed", { purchaseId: purchase.id, productId: purchase.productId, quoteId: quote.id, reason: "quote_expired" }, quote.subject);
        }
        await this.events.emit("quote.expired", { quoteId: quote.id, productId: quote.productId }, quote.subject);
      }
      if (expired.length > 0) {
        this.observability.metrics.increment("foundry.business.quotes.expired", expired.length);
      }
      return expired.length;
    });
  }

  private async runIdempotent<T>(scope: string, key: string, work: () => Promise<T>): Promise<T> {
    const existing = await this.repos.idempotency.find(scope, key);
    if (existing?.status === "completed" && existing.responseJson) return JSON.parse(existing.responseJson) as T;
    if (existing) throw new BusinessError("Idempotency key is already in progress", "idempotency_in_progress");
    await this.repos.idempotency.create({ scope, key, status: "started" });
    const result = await work();
    await this.repos.idempotency.complete(scope, key, JSON.stringify(result));
    return result;
  }
}

export interface ProductPurchaseOptions extends WalletResolutionContext {
  optionKey: string;
  idempotencyKey?: string;
  spendWalletsByCurrencyId?: Record<BusinessId, BusinessId>;
  grantWalletsByCurrencyId?: Record<BusinessId, BusinessId>;
  quoteTtlMs?: number;
}

export class ProductService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly ledger: LedgerService,
    private readonly grants: GrantService,
    private readonly events: BusinessEventPublisher,
    private readonly policies: BusinessPolicyRegistry,
    private readonly amountPolicy: AmountPolicy,
    private readonly observability: FoundryObservability,
    private readonly walletResolver: WalletResolver,
    private readonly priceResolver: PriceResolver
  ) {}

  async create(input: Omit<Product, "id" | "createdAt">): Promise<Product> {
    validateGrants(input.grants, this.amountPolicy);
    validateAcquisitionOptions(input.acquisitionOptions, this.amountPolicy);
    return this.repos.products.create(input);
  }

  list(): Promise<Product[]> {
    return this.repos.products.list();
  }

  async grantProduct(subject: SubjectReference, productId: BusinessId, options: WalletResolutionContext = {}): Promise<Product> {
    return this.repos.transactions.run(async () => {
      const product = await this.repos.products.findById(productId);
      if (!product) throw new BusinessError("Product not found", "product_not_found");
      await assertBusinessPolicies({
        action: "product.grant",
        subject,
        target: { type: "product", value: product },
        repos: this.repos,
        policies: this.policies,
        events: this.events,
        observability: this.observability
      });
      await this.grants.apply(subject, product.grants, { referenceType: "product", referenceId: product.id, ...options });
      await this.events.emit("product.granted", { productId }, subject);
      return product;
    });
  }

  async purchase(subject: SubjectReference, productId: BusinessId, options: ProductPurchaseOptions): Promise<ProductPurchaseResult> {
    if (!options.optionKey) {
      throw new BusinessError("Acquisition option key is required", "acquisition_option_required");
    }

    return this.repos.transactions.run(async () => {
      const operation = async (): Promise<ProductPurchaseResult> => {
        const product = await this.repos.products.findById(productId);
        if (!product) throw new BusinessError("Product not found", "product_not_found");

        const option = product.acquisitionOptions?.find((candidate) => candidate.key === options.optionKey);
        if (!option) {
          throw new BusinessError("Acquisition option not found", "acquisition_option_not_found");
        }

        validateAcquisitionOption(option, this.amountPolicy);

        await assertBusinessPolicies({
          action: "product.purchase",
          subject,
          target: { type: "product", value: product },
          repos: this.repos,
          policies: this.policies,
          events: this.events,
          observability: this.observability,
          metadata: { acquisitionOption: option, optionKey: option.key }
        });

        if (option.policies) {
          await assertBusinessPolicies({
            action: "product.purchase",
            subject,
            target: { type: "product", value: { ...product, policies: option.policies } },
            repos: this.repos,
            policies: this.policies,
            events: this.events,
            observability: this.observability,
            metadata: { acquisitionOption: option, optionKey: option.key }
          });
        }

        const paymentRequirements = option.requirements.filter(
          (requirement): requirement is Extract<AcquisitionRequirement, { type: "payment.price" }> => requirement.type === "payment.price"
        );

        if (paymentRequirements.length > 0) {
          const amounts: ResolvedPrice[] = [];
          for (const requirement of paymentRequirements) {
            try {
              amounts.push(await this.priceResolver.resolve({
                subject,
                product,
                option,
                priceRef: requirement.priceRef,
                repositories: this.repos,
                amountPolicy: this.amountPolicy
              }));
            } catch (error) {
              if (error instanceof PriceResolutionError) {
                throw new BusinessError(error.message, error.code);
              }
              throw error;
            }
          }

          const quote = await this.repos.quotes.create({
            subject,
            productId: product.id,
            optionKey: option.key,
            requirements: option.requirements,
            amounts,
            status: "open",
            expiresAt: new Date(Date.now() + (options.quoteTtlMs ?? 15 * 60 * 1000)).toISOString()
          });
          await this.events.emit("quote.created", { quoteId: quote.id, productId: product.id, optionKey: option.key }, subject);
          const purchase = await this.repos.purchases.create({
            subject,
            productId: product.id,
            optionKey: option.key,
            quoteId: quote.id,
            status: "payment_required",
            completedAt: undefined
          });
          await this.events.emit("purchase.created", { purchaseId: purchase.id, productId: product.id, optionKey: option.key }, subject);
          await this.events.emit("purchase.payment_required", { productId: product.id, purchaseId: purchase.id, quoteId: quote.id }, subject);
          this.observability.metrics.increment("foundry.business.product.purchase.payment_required", 1, { productId: product.id });
          return { status: "payment_required", product, purchase, quote };
        }

        const purchase = await this.repos.purchases.create({
          subject,
          productId: product.id,
          optionKey: option.key,
          quoteId: undefined,
          status: "completed",
          completedAt: new Date().toISOString()
        });
        await this.events.emit("purchase.created", { purchaseId: purchase.id, productId: product.id, optionKey: option.key }, subject);

        const spendWalletsByCurrencyId = options.spendWalletsByCurrencyId ?? options.walletsByCurrencyId;
        const costEntries = [];
        for (const requirement of option.requirements.filter(
          (candidate): candidate is Extract<AcquisitionRequirement, { type: "wallet.currency" }> => candidate.type === "wallet.currency"
        )) {
          const resolved = await this.resolveWalletCost(subject, requirement, spendWalletsByCurrencyId);
          costEntries.push({
            walletId: resolved.walletId,
            currencyId: requirement.currencyId,
            amount: `-${requirement.amount}`
          });
        }

        if (costEntries.length > 0) {
          await this.ledger.transact({
            reason: "product.purchase",
            idempotencyKey: options.idempotencyKey ? `product.purchase:${options.idempotencyKey}:cost` : undefined,
            referenceType: "purchase",
            referenceId: purchase.id,
            entries: costEntries,
            actor: subject,
            allowNegativeBalances: false
          });
        }

        await this.grants.apply(subject, product.grants, {
          referenceType: "purchase",
          referenceId: purchase.id,
          walletsByCurrencyId: options.grantWalletsByCurrencyId ?? options.walletsByCurrencyId
        });
        await this.events.emit("purchase.completed", { purchaseId: purchase.id, productId: product.id }, subject);
        await this.events.emit("product.purchased", { productId: product.id, purchaseId: purchase.id, optionKey: option.key }, subject);
        this.observability.metrics.increment("foundry.business.product.purchased", 1, { productId: product.id });
        return { status: "completed", product, purchase };
      };

      if (options.idempotencyKey) {
        return this.runIdempotent(`product.purchase:${productId}:${options.optionKey}`, options.idempotencyKey, operation);
      }
      return operation();
    });
  }

  private async resolveWalletCost(
    subject: SubjectReference,
    requirement: Extract<AcquisitionRequirement, { type: "wallet.currency" }>,
    walletsByCurrencyId: Record<BusinessId, BusinessId> | undefined
  ): Promise<{ walletId: BusinessId }> {
    try {
      return await this.walletResolver.resolve({
        subject,
        grant: { type: "currency", currencyId: requirement.currencyId, amount: requirement.amount },
        context: { walletsByCurrencyId },
        repositories: this.repos
      });
    } catch (error) {
      if (error instanceof WalletResolutionError) {
        throw new BusinessError(error.message, error.code);
      }
      throw error;
    }
  }

  private async runIdempotent<T>(scope: string, key: string, work: () => Promise<T>): Promise<T> {
    const existing = await this.repos.idempotency.find(scope, key);
    if (existing?.status === "completed" && existing.responseJson) return JSON.parse(existing.responseJson) as T;
    if (existing) throw new BusinessError("Idempotency key is already in progress", "idempotency_in_progress");
    await this.repos.idempotency.create({ scope, key, status: "started" });
    const result = await work();
    await this.repos.idempotency.complete(scope, key, JSON.stringify(result));
    return result;
  }
}

export class SubscriptionService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly grants: GrantService,
    private readonly events: BusinessEventPublisher,
    private readonly policies: BusinessPolicyRegistry,
    private readonly amountPolicy: AmountPolicy,
    private readonly observability: FoundryObservability
  ) {}

  async createPlan(input: Omit<Plan, "id" | "createdAt">): Promise<Plan> {
    if (input.priceAmount) assertMinorUnitAmount(input.priceAmount, this.amountPolicy);
    validateGrants(input.grants, this.amountPolicy);
    return this.repos.plans.create(input);
  }

  plans(): Promise<Plan[]> {
    return this.repos.plans.list();
  }

  async create(subject: SubjectReference, planId: BusinessId, options: { idempotencyKey?: string } & WalletResolutionContext = {}): Promise<Subscription> {
    return this.repos.transactions.run(async () => {
      const operation = async () => {
        const plan = await this.repos.plans.findById(planId);
        if (!plan) throw new BusinessError("Plan not found", "plan_not_found");
        await assertBusinessPolicies({
          action: "plan.subscribe",
          subject,
          target: { type: "plan", value: plan },
          repos: this.repos,
          policies: this.policies,
          events: this.events,
          observability: this.observability
        });
        const startsAt = new Date().toISOString();
        const expiresAt = plan.durationDays ? addDays(new Date(), plan.durationDays).toISOString() : undefined;
        const subscription = await this.repos.subscriptions.create({
          subject,
          planId,
          status: "active",
          startsAt,
          expiresAt,
          cancelAtPeriodEnd: false
        });
        await this.grants.apply(subject, plan.grants, { referenceType: "subscription", referenceId: subscription.id, ...options });
        await this.events.emit("subscription.created", { subscriptionId: subscription.id }, subject);
        this.observability.metrics.increment("foundry.business.subscription.created", 1, { planId });
        return subscription;
      };

      if (options.idempotencyKey) {
        return this.runIdempotent("subscription.create", options.idempotencyKey, operation);
      }
      return operation();
    });
  }

  list(subject: SubjectReference, options: CursorPagination = {}): Promise<PaginatedResult<Subscription>> {
    return this.repos.subscriptions.listBySubject(subject, options);
  }

  async renew(subject: SubjectReference, subscriptionId: BusinessId, options: { idempotencyKey?: string } & WalletResolutionContext = {}): Promise<Subscription> {
    return this.repos.transactions.run(async () => {
      const operation = async () => {
        const subscription = await this.repos.subscriptions.findById(subscriptionId);
        if (!subscription) throw new BusinessError("Subscription not found", "subscription_not_found");
        assertSameSubject(subject, subscription.subject);
        if (subscription.status !== "active") throw new BusinessError("Subscription is not active", "subscription_not_active");

        const plan = await this.repos.plans.findById(subscription.planId);
        if (!plan) throw new BusinessError("Plan not found", "plan_not_found");

        const nowDate = new Date();
        const base = subscription.expiresAt && subscription.expiresAt > nowDate.toISOString() ? new Date(subscription.expiresAt) : nowDate;
        const expiresAt = plan.durationDays ? addDays(base, plan.durationDays).toISOString() : undefined;
        const renewed = await this.repos.subscriptions.update({
          id: subscription.id,
          status: "active",
          expiresAt: expiresAt ?? null,
          cancelAtPeriodEnd: false,
          cancelledAt: null
        });

        await this.grants.apply(subscription.subject, plan.grants, { referenceType: "subscription_renewal", referenceId: renewed.id, ...options });
        await this.events.emit("subscription.renewed", { subscriptionId: renewed.id, planId: plan.id, expiresAt: renewed.expiresAt }, subscription.subject);
        this.observability.metrics.increment("foundry.business.subscription.renewed", 1, { planId: plan.id });
        return renewed;
      };

      if (options.idempotencyKey) {
        return this.runIdempotent(`subscription.renew:${subscriptionId}`, options.idempotencyKey, operation);
      }
      return operation();
    });
  }

  async cancelAtPeriodEnd(subject: SubjectReference, subscriptionId: BusinessId): Promise<Subscription> {
    return this.repos.transactions.run(async () => {
      const subscription = await this.repos.subscriptions.findById(subscriptionId);
      if (!subscription) throw new BusinessError("Subscription not found", "subscription_not_found");
      assertSameSubject(subject, subscription.subject);
      if (subscription.status !== "active") throw new BusinessError("Subscription is not active", "subscription_not_active");
      if (!subscription.expiresAt) throw new BusinessError("Subscription has no period end", "subscription_has_no_period_end");

      const updated = await this.repos.subscriptions.update({
        id: subscription.id,
        cancelAtPeriodEnd: true,
        cancelledAt: new Date().toISOString()
      });
      await this.events.emit("subscription.cancel_at_period_end", { subscriptionId: updated.id, expiresAt: updated.expiresAt }, subscription.subject);
      return updated;
    });
  }

  async cancelNow(subject: SubjectReference, subscriptionId: BusinessId): Promise<Subscription> {
    return this.repos.transactions.run(async () => {
      const subscription = await this.repos.subscriptions.findById(subscriptionId);
      if (!subscription) throw new BusinessError("Subscription not found", "subscription_not_found");
      assertSameSubject(subject, subscription.subject);
      if (subscription.status !== "active") throw new BusinessError("Subscription is not active", "subscription_not_active");
      const cancelled = await this.repos.subscriptions.update({
        id: subscription.id,
        status: "cancelled",
        cancelAtPeriodEnd: false,
        cancelledAt: new Date().toISOString()
      });
      await this.events.emit("subscription.cancelled", { subscriptionId: cancelled.id }, subscription.subject);
      return cancelled;
    });
  }

  async expireDue(options: { now?: Date; limit?: number } = {}): Promise<number> {
    return this.repos.transactions.run(async () => {
      const expired = await this.repos.subscriptions.listActiveExpired((options.now ?? new Date()).toISOString(), options.limit);
      for (const subscription of expired) {
        const updated = await this.repos.subscriptions.update({
          id: subscription.id,
          status: "expired",
          cancelAtPeriodEnd: false
        });
        await this.events.emit("subscription.expired", { subscriptionId: updated.id, planId: updated.planId }, updated.subject);
      }
      if (expired.length > 0) {
        this.observability.metrics.increment("foundry.business.subscription.expired", expired.length);
      }
      return expired.length;
    });
  }

  private async runIdempotent<T>(scope: string, key: string, work: () => Promise<T>): Promise<T> {
    const existing = await this.repos.idempotency.find(scope, key);
    if (existing?.status === "completed" && existing.responseJson) return JSON.parse(existing.responseJson) as T;
    if (existing) throw new BusinessError("Idempotency key is already in progress", "idempotency_in_progress");
    await this.repos.idempotency.create({ scope, key, status: "started" });
    const result = await work();
    await this.repos.idempotency.complete(scope, key, JSON.stringify(result));
    return result;
  }
}

export class CouponService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly effects: CouponEffectProcessorRegistry,
    private readonly events: BusinessEventPublisher,
    private readonly policies: BusinessPolicyRegistry,
    private readonly amountPolicy: AmountPolicy,
    private readonly observability: FoundryObservability
  ) {}

  async create(input: Omit<Coupon, "id" | "redeemedCount" | "createdAt">): Promise<Coupon> {
    for (const effect of input.effects) validateCouponEffect(effect, this.amountPolicy);
    return this.repos.coupons.create(input);
  }

  async redeem(subject: SubjectReference, code: string, options: { idempotencyKey?: string } & WalletResolutionContext = {}): Promise<Coupon> {
    return this.repos.transactions.run(async () => {
      const operation = async () => {
        const coupon = await this.repos.coupons.findByCode(code);
        if (!coupon || coupon.disabledAt || (coupon.expiresAt && coupon.expiresAt <= new Date().toISOString())) {
          throw new BusinessError("Coupon is not redeemable", "coupon_not_redeemable");
        }
        if (coupon.maxRedemptions !== undefined && coupon.redeemedCount >= coupon.maxRedemptions) {
          throw new BusinessError("Coupon redemption limit reached", "coupon_limit_reached");
        }
        await assertBusinessPolicies({
          action: "coupon.redeem",
          subject,
          target: { type: "coupon", value: coupon },
          repos: this.repos,
          policies: this.policies,
          events: this.events,
          observability: this.observability
        });

        await this.repos.coupons.recordRedemption(coupon.id, subject);
        const updated = await this.repos.coupons.incrementRedemption(coupon.id);
        for (const effect of coupon.effects) {
          const span = this.observability.tracer.startSpan("business.effect.apply", { effectType: effect.type });
          try {
            await this.effects.apply(effect, {
              subject,
              referenceType: "coupon",
              referenceId: coupon.id,
              repositories: this.repos,
              walletResolution: options
            });
            span.end();
          } catch (error) {
            span.end(error);
            if (error instanceof UnsupportedCouponEffectError) {
              throw new BusinessError(error.message, error.code);
            }
            throw error;
          }
        }
        await this.events.emit("coupon.redeemed", { couponId: coupon.id, code }, subject);
        this.observability.metrics.increment("foundry.business.coupon.redeemed", 1);
        return updated;
      };

      if (options.idempotencyKey) {
        return this.runIdempotent("coupon.redeem", options.idempotencyKey, operation);
      }
      return operation();
    });
  }

  private async runIdempotent<T>(scope: string, key: string, work: () => Promise<T>): Promise<T> {
    const existing = await this.repos.idempotency.find(scope, key);
    if (existing?.status === "completed" && existing.responseJson) return JSON.parse(existing.responseJson) as T;
    if (existing) throw new BusinessError("Idempotency key is already in progress", "idempotency_in_progress");
    await this.repos.idempotency.create({ scope, key, status: "started" });
    const result = await work();
    await this.repos.idempotency.complete(scope, key, JSON.stringify(result));
    return result;
  }
}

export class GiftCardService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly coupons: CouponService,
    private readonly events: BusinessEventPublisher,
    private readonly policies: BusinessPolicyRegistry,
    private readonly amountPolicy: AmountPolicy,
    private readonly observability: FoundryObservability
  ) {}

  async create(input: Omit<GiftCard, "id" | "createdAt" | "redeemedAt">): Promise<GiftCard> {
    if (input.prepaidValue) assertMinorUnitAmount(input.prepaidValue, this.amountPolicy);
    return this.repos.giftCards.create(input);
  }

  async redeem(subject: SubjectReference, code: string, options: { idempotencyKey?: string } & WalletResolutionContext = {}): Promise<GiftCard> {
    return this.repos.transactions.run(async () => {
      const giftCard = await this.repos.giftCards.findByCode(code);
      if (!giftCard || giftCard.redeemedAt) throw new BusinessError("Gift card is not redeemable", "gift_card_not_redeemable");
      await assertBusinessPolicies({
        action: "gift_card.redeem",
        subject,
        target: { type: "gift_card", value: giftCard },
        repos: this.repos,
        policies: this.policies,
        events: this.events,
        observability: this.observability
      });
      await this.coupons.redeem(subject, code, options);
      const redeemed = await this.repos.giftCards.markRedeemed(giftCard.id);
      await this.events.emit("gift_card.redeemed", { giftCardId: giftCard.id }, subject);
      return redeemed;
    });
  }
}

export class IdempotencyService {
  constructor(private readonly repos: BusinessRepositories) {}

  async run<T>(scope: string, key: string, work: () => Promise<T>): Promise<T> {
    return this.repos.transactions.run(async () => {
      const existing = await this.repos.idempotency.find(scope, key);
      if (existing?.status === "completed" && existing.responseJson) return JSON.parse(existing.responseJson) as T;
      if (existing) throw new BusinessError("Idempotency key is already in progress", "idempotency_in_progress");
      await this.repos.idempotency.create({ scope, key, status: "started" });
      const result = await work();
      await this.repos.idempotency.complete(scope, key, JSON.stringify(result));
      return result;
    });
  }
}

export class BusinessOutboxService implements OutboxDispatcher {
  private readonly dispatcher: OutboxDispatcher;

  constructor(private readonly repos: BusinessRepositories, eventBus: EventBus) {
    this.dispatcher = createOutboxDispatcher(repos.outbox, eventBus, {
      map: (event) => ({
        type: event.type,
        payload: event.payload,
        options: { actor: event.actor, actorId: event.actor?.id }
      })
    });
  }

  listPending(limit?: number): Promise<BusinessOutboxEvent[]> {
    return this.repos.outbox.listPending(limit);
  }

  async dispatchPending(limit?: number): Promise<number> {
    return this.dispatcher.dispatchPending(limit);
  }
}

export class BusinessReadModelService {
  constructor(private readonly repos: BusinessRepositories) {}

  balancesByOwner(owner: SubjectReference) {
    return this.repos.readModels.balancesByOwner(owner);
  }

  activeEntitlements(subject: SubjectReference) {
    return this.repos.readModels.activeEntitlements(subject);
  }

  activeSubscriptions(subject: SubjectReference) {
    return this.repos.readModels.activeSubscriptions(subject);
  }

  couponStats(couponId: BusinessId) {
    return this.repos.readModels.couponStats(couponId);
  }
}

export class BusinessEventPublisher {
  constructor(private readonly repos: BusinessRepositories) {}

  async emit<TPayload extends Record<string, unknown>>(type: string, payload: TPayload, actor?: SubjectReference): Promise<void> {
    await this.repos.outbox.append({ type, payload, actor });
  }
}

export interface BusinessServices {
  policies: BusinessPolicyRegistry;
  effects: CouponEffectProcessorRegistry;
  currencies: CurrencyService;
  wallets: WalletService;
  ledger: LedgerService;
  inventory: InventoryService;
  entitlements: EntitlementService;
  grants: GrantService;
  prices: PriceService;
  products: ProductService;
  purchases: PurchaseService;
  subscriptions: SubscriptionService;
  coupons: CouponService;
  giftCards: GiftCardService;
  idempotency: IdempotencyService;
  outbox: BusinessOutboxService;
  readModels: BusinessReadModelService;
}

export interface CreateBusinessServicesOptions {
  policies?: BusinessPolicyRegistry;
  effects?: CouponEffectProcessorRegistry;
  amountPolicy?: AmountPolicy;
  walletResolver?: WalletResolver;
  priceResolver?: PriceResolver;
  registerStandardPolicies?: boolean;
  observability?: FoundryObservability;
}

export function createBusinessServices(repos: BusinessRepositories, events: EventBus, options: CreateBusinessServicesOptions = {}): BusinessServices {
  const amountPolicy = options.amountPolicy ?? defaultAmountPolicy;
  const observability = options.observability ?? createLocalNoopObservability();
  const policies = options.policies ?? new BusinessPolicyRegistry();
  const walletResolver = options.walletResolver ?? new StrictWalletResolver();
  const priceResolver = options.priceResolver ?? new RepositoryPriceResolver();
  if (options.registerStandardPolicies ?? true) {
    for (const policy of createStandardBusinessPolicies()) {
      if (!policies.has(policy.name)) policies.register(policy);
    }
  }
  const eventPublisher = new BusinessEventPublisher(repos);
  const ledger = new LedgerService(repos, eventPublisher, amountPolicy, observability);
  const inventory = new InventoryService(repos, eventPublisher);
  const entitlements = new EntitlementService(repos, eventPublisher);
  const grants = new GrantService(repos, ledger, inventory, entitlements, amountPolicy, walletResolver);
  const prices = new PriceService(repos, eventPublisher, amountPolicy);
  const purchases = new PurchaseService(repos, grants, eventPublisher, observability);
  const effects = options.effects ?? createDefaultCouponEffectProcessors({
    applyGrants: (subject, grantsToApply, context) => grants.apply(subject, grantsToApply, context)
  });
  const coupons = new CouponService(repos, effects, eventPublisher, policies, amountPolicy, observability);
  return {
    policies,
    effects,
    currencies: new CurrencyService(repos, eventPublisher, amountPolicy),
    wallets: new WalletService(repos, eventPublisher),
    ledger,
    inventory,
    entitlements,
    grants,
    prices,
    products: new ProductService(repos, ledger, grants, eventPublisher, policies, amountPolicy, observability, walletResolver, priceResolver),
    purchases,
    subscriptions: new SubscriptionService(repos, grants, eventPublisher, policies, amountPolicy, observability),
    coupons,
    giftCards: new GiftCardService(repos, coupons, eventPublisher, policies, amountPolicy, observability),
    idempotency: new IdempotencyService(repos),
    outbox: new BusinessOutboxService(repos, events),
    readModels: new BusinessReadModelService(repos)
  };
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function assertSameSubject(expected: SubjectReference, actual: SubjectReference): void {
  if (expected.type !== actual.type || expected.id !== actual.id) {
    throw new BusinessError("Subscription does not belong to subject", "subscription_subject_mismatch");
  }
}

async function assertBusinessPolicies(input: {
  action: BusinessPolicyAction;
  subject: SubjectReference;
  target: BusinessPolicyTarget;
  repos: BusinessRepositories;
  policies: BusinessPolicyRegistry;
  events: BusinessEventPublisher;
  observability: FoundryObservability;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const span = input.observability.tracer.startSpan("business.policy.evaluate", {
    action: input.action,
    targetType: input.target.type
  });
  const result = await input.policies.evaluate(input.target.value.policies, {
    action: input.action,
    subject: input.subject,
    target: input.target,
    repositories: input.repos,
    now: new Date(),
    metadata: input.metadata
  });
  span.end();

  if (result.allowed) {
    return;
  }

  input.observability.metrics.increment("foundry.business.policy.denied", 1, {
    action: input.action,
    reason: result.reason
  });
  await input.events.emit(
    "business.policy.denied",
    {
      action: input.action,
      targetType: input.target.type,
      targetId: input.target.value.id,
      policyName: result.policyName,
      reason: result.reason
    },
    input.subject
  );

  throw new BusinessError(result.publicMessage ?? "Business policy denied", result.reason);
}

function validateGrants(grants: Grant[], amountPolicy: AmountPolicy): void {
  for (const grant of grants) {
    if (grant.type === "currency") {
      assertMinorUnitAmount(grant.amount, amountPolicy);
    }
    if (grant.type === "inventory" && grant.quantity !== undefined && (!Number.isInteger(grant.quantity) || grant.quantity < 1)) {
      throw new BusinessError("Inventory grant quantity must be a positive integer", "invalid_inventory_grant_quantity");
    }
    if (grant.type === "duration" && (!Number.isInteger(grant.durationDays) || grant.durationDays < 1)) {
      throw new BusinessError("Duration grant must be a positive integer number of days", "invalid_duration_grant");
    }
  }
}

function validateAcquisitionOptions(options: AcquisitionOption[] | undefined, amountPolicy: AmountPolicy): void {
  if (!options) return;
  const keys = new Set<string>();
  for (const option of options) {
    if (!option.key) {
      throw new BusinessError("Acquisition option key is required", "invalid_acquisition_option");
    }
    if (keys.has(option.key)) {
      throw new BusinessError("Acquisition option keys must be unique", "duplicate_acquisition_option");
    }
    keys.add(option.key);
    validateAcquisitionOption(option, amountPolicy);
  }
}

function validateAcquisitionOption(option: AcquisitionOption, amountPolicy: AmountPolicy): void {
  if (!Array.isArray(option.requirements) || option.requirements.length === 0) {
    throw new BusinessError("Acquisition option requires at least one requirement", "invalid_acquisition_option");
  }
  for (const requirement of option.requirements) {
    if (requirement.type === "wallet.currency") {
      assertPositiveMinorUnitAmount(requirement.amount, amountPolicy);
    } else if (requirement.type === "payment.price") {
      if (!requirement.priceRef) {
        throw new BusinessError("Payment price requirement requires a priceRef", "invalid_acquisition_requirement");
      }
    } else {
      throw new BusinessError("Unsupported acquisition requirement", "unsupported_acquisition_requirement");
    }
  }
}

function assertPositiveMinorUnitAmount(amount: string, amountPolicy: AmountPolicy): void {
  assertMinorUnitAmount(amount, amountPolicy);
  if (BigInt(amount) <= 0n) {
    throw new BusinessError("Acquisition amount must be positive", "invalid_acquisition_amount");
  }
}

function validateCouponEffect(effect: Coupon["effects"][number], amountPolicy: AmountPolicy): void {
  if (effect.type === "grant") validateGrants(effect.grants, amountPolicy);
  if (effect.type === "discount") {
    if (effect.amountOff) assertMinorUnitAmount(effect.amountOff, amountPolicy);
    if (effect.percentOff !== undefined && (effect.percentOff <= 0 || effect.percentOff > 100)) {
      throw new BusinessError("Discount percent must be between 0 and 100", "invalid_discount_percent");
    }
  }
  if (effect.type === "duration" && (!Number.isInteger(effect.durationDays) || effect.durationDays < 1)) {
    throw new BusinessError("Duration effect must be a positive integer number of days", "invalid_duration_effect");
  }
}

function createLocalNoopObservability(): FoundryObservability {
  return {
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    metrics: { increment() {}, observe() {}, gauge() {} },
    tracer: { startSpan: () => ({ setAttribute() {}, end() {} }) },
    health: { register() {}, async run() { return {}; } },
    diagnostics: { register() {}, async collect() { return {}; } }
  };
}
