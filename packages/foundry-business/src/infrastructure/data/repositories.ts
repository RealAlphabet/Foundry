import type { DataStore } from "foundry-data";
import type {
  BusinessRepositories,
  BusinessOutboxRepository,
  BusinessReadModelRepository,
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
  BusinessTransactionManager,
  WalletRepository
} from "../../core/repositories.js";
import {
  DataCurrencyRepository,
  DataPlanRepository,
  DataPriceRepository,
  DataProductRepository
} from "./repositories/catalog.js";
import {
  DataPurchaseRepository,
  DataQuoteRepository
} from "./repositories/commerce-flow.js";
import {
  DataLedgerRepository,
  DataWalletRepository
} from "./repositories/ledger.js";
import {
  DataEntitlementRepository,
  DataInventoryRepository
} from "./repositories/possession.js";
import {
  DataCouponRepository,
  DataGiftCardRepository
} from "./repositories/promotions.js";
import { DataBusinessReadModelRepository } from "./repositories/read-models.js";
import {
  DataBusinessOutboxRepository,
  DataIdempotencyRepository
} from "./repositories/reliability.js";
import { DataSubscriptionRepository } from "./repositories/subscriptions.js";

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

export function createDataBusinessRepositories(data: DataStore): BusinessRepositories {
  const createForStore = (store: DataStore): Omit<BusinessRepositories, "transactions"> => ({
    ...createDataBusinessCatalogRepositories(store),
    ...createDataBusinessLedgerRepositories(store),
    ...createDataBusinessPossessionRepositories(store),
    ...createDataBusinessCommerceFlowRepositories(store),
    ...createDataBusinessSubscriptionRepositories(store),
    ...createDataBusinessPromotionRepositories(store),
    ...createDataBusinessReliabilityRepositories(store),
    ...createDataBusinessReadModelRepositories(store)
  });

  return {
    transactions: new DataBusinessTransactionManager(data, createForStore),
    ...createForStore(data)
  };
}

class DataBusinessTransactionManager implements BusinessTransactionManager {
  constructor(
    private readonly data: DataStore,
    private readonly createForStore: (store: DataStore) => Omit<BusinessRepositories, "transactions">
  ) {}

  run<T>(work: (repos: BusinessRepositories) => Promise<T> | T): Promise<T> {
    return this.data.transaction.run((store) => {
      const repositories: BusinessRepositories = {
        transactions: new DataBusinessTransactionManager(store, this.createForStore),
        ...this.createForStore(store)
      };
      return work(repositories);
    });
  }
}

export * from "./repositories/catalog.js";
export * from "./repositories/commerce-flow.js";
export * from "./repositories/ledger.js";
export * from "./repositories/possession.js";
export * from "./repositories/promotions.js";
export * from "./repositories/read-models.js";
export * from "./repositories/reliability.js";
export * from "./repositories/subscriptions.js";
