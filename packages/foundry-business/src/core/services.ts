import type { EventBus } from "foundry-events";
import type { OutboxRepository } from "foundry-events";
import type { FoundryObservability } from "foundry-observability";
import { defaultAmountPolicy } from "./amounts.js";
import {
  createDefaultCouponEffectProcessors,
  CouponEffectProcessorRegistry
} from "./effects.js";
import { BusinessPolicyRegistry } from "./policies.js";
import {
  RepositoryPriceResolver,
  type PriceResolver
} from "./price-resolution.js";
import type { BusinessRepositories } from "./repositories.js";
import { createStandardBusinessPolicies } from "./standard-policies.js";
import type {
  AmountPolicy,
  BusinessId,
  CursorPagination,
  PaginatedResult,
  SubjectReference,
  Wallet
} from "./types.js";
import {
  StrictWalletResolver,
  type WalletResolutionContext,
  type WalletResolver
} from "./wallet-resolution.js";
import { GrantService } from "./grant-service.js";
import { PurchaseService } from "./purchase-service.js";
import { ProductService, type ProductPurchaseOptions } from "./product-service.js";
import { SubscriptionService } from "./subscription-service.js";
import { CouponService, GiftCardService } from "./promotion-services.js";
import { CurrencyService } from "./currency-service.js";
import { WalletService } from "./wallet-service.js";
import { LedgerService } from "./ledger-service.js";
import { InventoryService } from "./inventory-service.js";
import { EntitlementService } from "./entitlement-service.js";
import { PriceService } from "./price-service.js";
import { IdempotencyService } from "./idempotency-service.js";
import {
  BusinessEventPublisher,
  BusinessOutboxService,
  BusinessReadModelService
} from "./outbox-services.js";

export { BusinessError } from "./errors.js";
export { GrantService } from "./grant-service.js";
export { PurchaseService } from "./purchase-service.js";
export { ProductService, type ProductPurchaseOptions } from "./product-service.js";
export { SubscriptionService } from "./subscription-service.js";
export { CouponService, GiftCardService } from "./promotion-services.js";
export {
  addDays,
  assertSameSubject,
  validateAcquisitionOption,
  validateAcquisitionOptions,
  validateCouponEffect,
  validateGrants
} from "./business-validators.js";
export { CurrencyService } from "./currency-service.js";
export { WalletService } from "./wallet-service.js";
export { LedgerService } from "./ledger-service.js";
export { InventoryService } from "./inventory-service.js";
export { EntitlementService } from "./entitlement-service.js";
export { PriceService } from "./price-service.js";
export { IdempotencyService } from "./idempotency-service.js";
export {
  BusinessEventPublisher,
  BusinessOutboxService,
  BusinessReadModelService
} from "./outbox-services.js";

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
  outbox?: OutboxRepository;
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
  const eventPublisher = new BusinessEventPublisher(options.outbox ?? repos.outbox);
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

function createLocalNoopObservability(): FoundryObservability {
  return {
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    metrics: { increment() {}, observe() {}, gauge() {} },
    tracer: { startSpan: () => ({ setAttribute() {}, end() {} }) },
    health: { register() {}, async run() { return {}; } },
    diagnostics: { register() {}, async collect() { return {}; } }
  };
}
