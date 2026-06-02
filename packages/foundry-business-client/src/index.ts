import { BusinessHttpClient, type FoundryBusinessClientOptions } from "./http.js";
import type {
  BusinessAccessCheckOptions,
  BusinessBalance,
  BusinessCurrency,
  BusinessGrantDestinationRequest,
  BusinessEntitlement,
  BusinessInventoryItem,
  BusinessPaginatedResult,
  BusinessPaginationRequest,
  BusinessPlan,
  BusinessPrice,
  BusinessProduct,
  BusinessProductPurchaseRequest,
  BusinessProductPurchaseResult,
  BusinessPurchase,
  BusinessQuote,
  BusinessSubscription,
  BusinessWallet
} from "./types.js";

export class FoundryBusinessClient {
  private readonly http: BusinessHttpClient;

  constructor(options: FoundryBusinessClientOptions) {
    this.http = new BusinessHttpClient(options);
  }

  setToken(token: string | undefined): void {
    this.http.setToken(token);
  }

  currencies = {
    list: async (): Promise<BusinessCurrency[]> => {
      const response = await this.http.request<{ currencies: BusinessCurrency[] }>("/business/currencies");
      return response.currencies;
    }
  };

  prices = {
    list: async (): Promise<BusinessPrice[]> => {
      const response = await this.http.request<{ prices: BusinessPrice[] }>("/business/prices");
      return response.prices;
    }
  };

  wallets = {
    list: async (): Promise<BusinessWallet[]> => {
      const response = await this.http.request<{ wallets: BusinessWallet[] }>("/business/wallets");
      return response.wallets;
    },
    create: async (): Promise<BusinessWallet> => {
      const response = await this.http.request<{ wallet: BusinessWallet }>("/business/wallets", { method: "POST" });
      return response.wallet;
    }
  };

  balances = {
    list: async (walletId?: string): Promise<BusinessBalance[]> => {
      const path = walletId ? `/business/wallets/${walletId}/balances` : "/business/balances";
      const response = await this.http.request<{ balances: BusinessBalance[] }>(path);
      return response.balances;
    }
  };

  inventory = {
    list: async (): Promise<BusinessInventoryItem[]> => {
      const response = await this.http.request<{ items: BusinessInventoryItem[] }>("/business/inventory");
      return response.items;
    }
  };

  entitlements = {
    list: async (): Promise<BusinessEntitlement[]> => {
      const response = await this.http.request<{ entitlements: BusinessEntitlement[] }>("/business/entitlements");
      return response.entitlements;
    }
  };

  access = {
    hasEntitlement: async (key: string, options: BusinessAccessCheckOptions = {}): Promise<boolean> => {
      const entitlements = await this.entitlements.list();
      const now = accessNow(options);
      return entitlements.some((entitlement) => entitlement.key === key && isActiveUntil(entitlement.expiresAt, now));
    },
    hasAnyEntitlement: async (keys: string[], options: BusinessAccessCheckOptions = {}): Promise<boolean> => {
      const wanted = new Set(keys);
      const entitlements = await this.entitlements.list();
      const now = accessNow(options);
      return entitlements.some((entitlement) => wanted.has(entitlement.key) && isActiveUntil(entitlement.expiresAt, now));
    },
    hasActiveSubscription: async (options: BusinessAccessCheckOptions = {}): Promise<boolean> => {
      const subscriptions = await this.subscriptions.list({ limit: 100 });
      const now = accessNow(options);
      return subscriptions.items.some((subscription) => isActiveSubscription(subscription, now));
    },
    hasActiveSubscriptionInGroup: async (groupKey: string, options: BusinessAccessCheckOptions = {}): Promise<boolean> => {
      const [plans, subscriptions] = await Promise.all([
        this.plans.list(),
        this.subscriptions.list({ limit: 100 })
      ]);
      const planIds = new Set(plans.filter((plan) => plan.groupKey === groupKey).map((plan) => plan.id));
      const now = accessNow(options);
      return subscriptions.items.some((subscription) => planIds.has(subscription.planId) && isActiveSubscription(subscription, now));
    }
  };

  products = {
    list: async (): Promise<BusinessProduct[]> => {
      const response = await this.http.request<{ products: BusinessProduct[] }>("/business/products");
      return response.products;
    },
    purchase: async (productId: string, options: BusinessProductPurchaseRequest): Promise<BusinessProductPurchaseResult> => {
      const response = await this.http.request<{ result: BusinessProductPurchaseResult }>(`/business/products/${productId}/purchase`, {
        method: "POST",
        body: JSON.stringify(options)
      });
      return response.result;
    }
  };

  purchases = {
    list: async (options: BusinessPaginationRequest = {}): Promise<BusinessPaginatedResult<BusinessPurchase>> => {
      const response = await this.http.request<{ purchases: BusinessPurchase[]; nextCursor?: string }>(withQuery("/business/purchases", options));
      return { items: response.purchases, nextCursor: response.nextCursor };
    }
  };

  quotes = {
    list: async (options: BusinessPaginationRequest = {}): Promise<BusinessPaginatedResult<BusinessQuote>> => {
      const response = await this.http.request<{ quotes: BusinessQuote[]; nextCursor?: string }>(withQuery("/business/quotes", options));
      return { items: response.quotes, nextCursor: response.nextCursor };
    }
  };

  plans = {
    list: async (): Promise<BusinessPlan[]> => {
      const response = await this.http.request<{ plans: BusinessPlan[] }>("/business/plans");
      return response.plans;
    }
  };

  subscriptions = {
    list: async (options: BusinessPaginationRequest = {}): Promise<BusinessPaginatedResult<BusinessSubscription>> => {
      const response = await this.http.request<{ subscriptions: BusinessSubscription[]; nextCursor?: string }>(withQuery("/business/subscriptions", options));
      return { items: response.subscriptions, nextCursor: response.nextCursor };
    },
    create: async (planId: string, options: BusinessGrantDestinationRequest = {}): Promise<BusinessSubscription> => {
      const response = await this.http.request<{ subscription: BusinessSubscription }>("/business/subscriptions", {
        method: "POST",
        body: JSON.stringify({ planId, idempotencyKey: options.idempotencyKey, walletsByCurrencyId: options.walletsByCurrencyId })
      });
      return response.subscription;
    },
    renew: async (subscriptionId: string, options: BusinessGrantDestinationRequest = {}): Promise<BusinessSubscription> => {
      const response = await this.http.request<{ subscription: BusinessSubscription }>(`/business/subscriptions/${subscriptionId}/renew`, {
        method: "POST",
        body: JSON.stringify({ idempotencyKey: options.idempotencyKey, walletsByCurrencyId: options.walletsByCurrencyId })
      });
      return response.subscription;
    },
    cancelAtPeriodEnd: async (subscriptionId: string): Promise<BusinessSubscription> => {
      const response = await this.http.request<{ subscription: BusinessSubscription }>(`/business/subscriptions/${subscriptionId}/cancel-at-period-end`, {
        method: "POST"
      });
      return response.subscription;
    },
    cancelNow: async (subscriptionId: string): Promise<BusinessSubscription> => {
      const response = await this.http.request<{ subscription: BusinessSubscription }>(`/business/subscriptions/${subscriptionId}/cancel`, {
        method: "POST"
      });
      return response.subscription;
    }
  };

  coupons = {
    redeem: async (code: string, options: BusinessGrantDestinationRequest = {}) => {
      return this.http.request(`/business/coupons/${encodeURIComponent(code)}/redeem`, {
        method: "POST",
        body: JSON.stringify({ idempotencyKey: options.idempotencyKey, walletsByCurrencyId: options.walletsByCurrencyId })
      });
    }
  };

  giftCards = {
    redeem: async (code: string, options: BusinessGrantDestinationRequest = {}) => {
      return this.http.request(`/business/gift-cards/${encodeURIComponent(code)}/redeem`, {
        method: "POST",
        body: JSON.stringify({ idempotencyKey: options.idempotencyKey, walletsByCurrencyId: options.walletsByCurrencyId })
      });
    }
  };
}

export function createBusinessClient(options: FoundryBusinessClientOptions): FoundryBusinessClient {
  return new FoundryBusinessClient(options);
}

function withQuery(path: string, query: BusinessPaginationRequest): string {
  const params = new URLSearchParams();
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.cursor !== undefined) params.set("cursor", query.cursor);
  const rendered = params.toString();
  return rendered ? `${path}?${rendered}` : path;
}

function accessNow(options: BusinessAccessCheckOptions): string {
  if (!options.now) return new Date().toISOString();
  return options.now instanceof Date ? options.now.toISOString() : options.now;
}

function isActiveUntil(expiresAt: string | undefined, now: string): boolean {
  return !expiresAt || expiresAt > now;
}

function isActiveSubscription(subscription: BusinessSubscription, now: string): boolean {
  return subscription.status === "active" && isActiveUntil(subscription.expiresAt, now);
}

export * from "./http.js";
export * from "./types.js";
