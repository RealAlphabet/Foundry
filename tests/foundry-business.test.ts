import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { RequestHandler } from "express";
import { createFoundryKernel } from "../src/index.js";
import { ActionPipeline } from "../src/core/actions/index.js";
import { PersistentEventBus } from "../src/core/services/event-bus.js";
import { SQLiteConnection } from "../src/infrastructure/sqlite/database.js";
import { SQLiteEventRepository } from "../src/infrastructure/sqlite/sqlite-event-repository.js";
import { definePolicy, PolicyRegistry } from "../packages/foundry-policy/src/index.js";
import {
  businessActionNames,
  businessCatalogEntities,
  businessCommerceFlowEntities,
  businessDataEntities,
  businessLedgerEntities,
  businessPossessionEntities,
  businessPromotionEntities,
  businessReliabilityEntities,
  businessSubscriptionEntities,
  createDataBusinessCatalogRepositories,
  createDataBusinessCommerceFlowRepositories,
  createDataBusinessLedgerRepositories,
  createDataBusinessPossessionRepositories,
  createDataBusinessPromotionRepositories,
  createDataBusinessReadModelRepositories,
  createDataBusinessReliabilityRepositories,
  createDataBusinessSubscriptionRepositories,
  createBusinessModule,
  createBusinessActionDefinitions,
  createBusinessServices,
  defineBusinessPolicy,
  formatAmount,
  parseAmount,
  requireBusinessPolicy,
  SQLiteBusinessPersistence,
  type SubjectReference
} from "../packages/foundry-business/src/index.js";
import { SQLiteDataStore } from "foundry-data";

const user = (id = "user-1"): SubjectReference => ({ type: "user", id });

function setup() {
  const core = new SQLiteConnection({ path: ":memory:" });
  const business = new SQLiteBusinessPersistence(core.db);
  const events = new PersistentEventBus(new SQLiteEventRepository(core.db));
  const services = createBusinessServices(business, events);
  return { core, business, services };
}

async function walletFor(services: ReturnType<typeof setup>["services"], currencyId: string, subject = user()) {
  const wallet = await services.wallets.create(subject);
  return { wallet, walletsByCurrencyId: { [currencyId]: wallet.id } };
}

async function balanceAmount(services: ReturnType<typeof setup>["services"], walletId: string, currencyId: string): Promise<string> {
  const balance = (await services.wallets.balances(walletId)).find((candidate) => candidate.currencyId === currencyId);
  return balance?.amount ?? "0";
}

async function runMiddleware(middleware: RequestHandler): Promise<unknown> {
  return new Promise((resolve) => {
    const req = {
      method: "GET",
      path: "/reports",
      route: { path: "/reports" }
    };
    middleware(req as any, {} as any, (error?: unknown) => resolve(error));
  });
}

test("amount helpers parse and format minor units", () => {
  assert.equal(parseAmount("10.50", { decimals: 2 }), "1050");
  assert.equal(formatAmount("1050", { decimals: 2 }), "10.50");
  assert.equal(parseAmount("1.23456789", { decimals: 8 }), "123456789");
  assert.equal(formatAmount("1000000000000000000", { decimals: 18 }, { trimTrailingZeros: true }), "1");
  assert.throws(() => parseAmount("10.999", { decimals: 2 }));
  assert.throws(() => parseAmount("1e18", { decimals: 0 }));
});

test("business module can register services without mounting routes", async () => {
  const business = new SQLiteBusinessPersistence({ path: ":memory:" });
  const kernel = createFoundryKernel({
    events: {
      bus: {
        async emit() {}
      },
      worker: { enabled: false }
    }
  });
  const mountedPaths: string[] = [];
  kernel.runtime.mount = (path) => {
    mountedPaths.push(path);
  };
  const module = createBusinessModule({
    repositories: business,
    routes: { enabled: false }
  });

  try {
    await kernel.register(module);

    assert.ok(kernel.services.business);
    assert.deepEqual(mountedPaths, []);
  } finally {
    await kernel.dispose();
    business.transactions.close?.();
  }
});

test("business module declares the standard module manifest when using runtime data", () => {
  const module = createBusinessModule({ routes: { enabled: false } });

  assert.equal(module.version, "0.1.0");
  assert.deepEqual(module.dependencies, [
    { name: "foundation-core", required: true },
    { name: "foundry-data", required: true },
    { name: "foundry-events", required: true }
  ]);
  assert.deepEqual(module.data, { entities: businessDataEntities });
  assert.deepEqual(module.routes, { mountPath: "/business", enabled: false });
  assert.ok(module.governance?.resources?.length);
  assert.ok(module.actions?.length);
  assert.deepEqual(module.observability, {
    healthChecks: ["foundry-business.outbox"],
    diagnostics: ["foundry-business"],
    metrics: ["foundry.repository.query.duration_ms", "foundry.repository.query.errors"]
  });
});

test("business module can use runtime foundry-data repositories", async () => {
  const store = new SQLiteDataStore({ path: ":memory:" });
  const kernel = createFoundryKernel({
    data: { store },
    events: {
      bus: {
        async emit() {}
      },
      worker: { enabled: false }
    }
  });
  const module = createBusinessModule({ routes: { enabled: false } });

  try {
    await kernel.register(module);
    const currency = await module.services!.currencies.create({
      code: "credits",
      displayName: "Credits",
      decimals: 0,
      transferable: true
    });

    assert.equal(currency.code, "credits");
    assert.ok(module.repositories);
  } finally {
    await kernel.dispose();
  }
});

test("business action definitions can block before service handlers", async () => {
  const policies = new PolicyRegistry([
    definePolicy("business.action.denied", {
      evaluate() {
        return { effect: "deny", reason: "business_action_denied", publicMessage: "Business action denied" };
      }
    })
  ]);
  const actions = new ActionPipeline({
    policies,
    definitions: createBusinessActionDefinitions({
      [businessActionNames.productPurchase]: { policies: { refs: [{ name: "business.action.denied" }] } }
    })
  });
  let handlerCalled = false;

  const result = await actions.run(
    businessActionNames.productPurchase,
    { subject: { type: "user", id: "user-1" }, target: { type: "business.product", id: "product-1" } },
    () => {
      handlerCalled = true;
      return "never";
    },
    { transactionManager: { run: async (work) => work() } }
  );

  assert.equal(handlerCalled, false);
  assert.deepEqual(result, {
    status: "blocked",
    reason: "business_action_denied",
    message: "Business action denied",
    retryAfterSeconds: undefined
  });
});

test("business action definitions support checks and ACL before service handlers", async () => {
  const checkEvents: string[] = [];
  const checkedActions = new ActionPipeline({
    definitions: createBusinessActionDefinitions({
      [businessActionNames.couponRedeem]: {
        checks: [
          {
            name: "business.check.denied",
            evaluate(context) {
              checkEvents.push(`check:${context.action}`);
              return { effect: "deny", reason: "business_check_denied", message: "Business check denied" };
            }
          }
        ]
      }
    })
  });
  let checkHandlerCalled = false;

  const checkResult = await checkedActions.run(
    businessActionNames.couponRedeem,
    { subject: { type: "user", id: "user-1" }, target: { type: "business.coupon", id: "coupon-1" } },
    () => {
      checkHandlerCalled = true;
      return "never";
    },
    { transactionManager: { run: async (work) => work() } }
  );

  assert.equal(checkHandlerCalled, false);
  assert.deepEqual(checkEvents, [`check:${businessActionNames.couponRedeem}`]);
  assert.deepEqual(checkResult, {
    status: "blocked",
    reason: "business_check_denied",
    message: "Business check denied",
    retryAfterSeconds: undefined
  });

  const aclActions = new ActionPipeline({
    acl: {
      engine: {
        async can() {
          return { allowed: false, reason: "business_acl_denied", publicMessage: "Business ACL denied" };
        }
      }
    },
    definitions: createBusinessActionDefinitions({
      [businessActionNames.productGrant]: { acl: "required" }
    })
  });
  let aclHandlerCalled = false;

  const aclResult = await aclActions.run(
    businessActionNames.productGrant,
    { subject: { type: "user", id: "user-1" }, target: { type: "business.product", id: "product-1" } },
    () => {
      aclHandlerCalled = true;
      return "never";
    },
    { transactionManager: { run: async (work) => work() } }
  );

  assert.equal(aclHandlerCalled, false);
  assert.deepEqual(aclResult, {
    status: "blocked",
    reason: "business_acl_denied",
    message: "Business ACL denied"
  });
});

test("business user routes invoke configured action names", () => {
  const source = readFileSync(new URL("../packages/foundry-business/src/api/business-routes.ts", import.meta.url), "utf8");
  const routedActionKeys = [
    "currencyList",
    "priceList",
    "walletList",
    "walletCreate",
    "walletBalanceList",
    "balanceList",
    "inventoryList",
    "entitlementList",
    "productList",
    "productPurchase",
    "purchaseList",
    "quoteList",
    "planList",
    "subscriptionList",
    "subscriptionCreate",
    "subscriptionRenew",
    "subscriptionCancelAtPeriodEnd",
    "subscriptionCancel",
    "couponRedeem",
    "giftCardRedeem"
  ];

  for (const key of routedActionKeys) {
    assert.match(source, new RegExp(`actions\\.run\\(\\s*businessActionNames\\.${key}`));
  }
});

test("SQLiteBusinessPersistence fails on incompatible existing Business tables", () => {
  const core = new SQLiteConnection({ path: ":memory:" });
  core.db.exec(`
    CREATE TABLE business_balances (
      wallet_id TEXT NOT NULL,
      currency_id TEXT NOT NULL,
      amount TEXT NOT NULL,
      PRIMARY KEY (wallet_id, currency_id)
    );
    INSERT INTO business_balances (wallet_id, currency_id, amount) VALUES ('legacy-wallet', 'credits', '10');
  `);

  assert.throws(() => new SQLiteBusinessPersistence(core.db));
  core.close();
});

test("data-backed business catalog repositories keep Business-owned repository contracts", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  await data.migrate([...businessCatalogEntities, ...businessPossessionEntities]);
  const repos = createDataBusinessCatalogRepositories(data);

  const currency = await repos.currencies.create({
    code: "credits",
    displayName: "Credits",
    decimals: 0,
    transferable: false
  });
  const price = await repos.prices.create({
    key: "premium.monthly.usd",
    currencyCode: "USD",
    amount: "999",
    decimals: 2,
    active: true
  });
  const product = await repos.products.create({
    key: "starter",
    displayName: "Starter",
    grants: [{ type: "currency", currencyId: currency.id, amount: "100" }]
  });
  const plan = await repos.plans.create({
    key: "premium.monthly",
    groupKey: "premium",
    displayName: "Premium Monthly",
    priceCurrencyId: currency.id,
    priceAmount: "999",
    durationDays: 30,
    grants: [{ type: "entitlement", key: "Premium", durationDays: 30 }]
  });

  assert.equal((await repos.currencies.findByCode("credits"))?.id, currency.id);
  assert.equal((await repos.prices.findByKey("premium.monthly.usd"))?.id, price.id);
  assert.equal((await repos.products.findById(product.id))?.grants[0]?.type, "currency");
  assert.equal((await repos.plans.findById(plan.id))?.groupKey, "premium");
  assert.deepEqual((await repos.currencies.list()).map((item) => item.code), ["credits"]);
  assert.deepEqual((await repos.prices.list()).map((item) => item.key), ["premium.monthly.usd"]);

  data.close();
});

test("data-backed business ledger repositories keep Business-owned repository contracts", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  await data.migrate([...businessLedgerEntities]);
  const repos = createDataBusinessLedgerRepositories(data);

  const wallet = await repos.wallets.create(user());
  const first = await repos.ledger.transact({
    transaction: { reason: "seed", idempotencyKey: "ledger-seed" },
    entries: [{ walletId: wallet.id, currencyId: "credits", amount: "100" }]
  });
  const second = await repos.ledger.transact({
    transaction: { reason: "seed", idempotencyKey: "ledger-seed" },
    entries: [{ walletId: wallet.id, currencyId: "credits", amount: "100" }]
  });

  assert.equal(first.transaction.id, second.transaction.id);
  assert.equal((await repos.wallets.listByOwner(user()))[0]?.id, wallet.id);
  assert.deepEqual(await repos.ledger.listBalances(wallet.id), [{ walletId: wallet.id, currencyId: "credits", amount: "100" }]);
  assert.equal((await repos.ledger.listTransactions())[0]?.id, first.transaction.id);
  await assert.rejects(
    () =>
      repos.ledger.transact({
        transaction: { reason: "overspend" },
        entries: [{ walletId: wallet.id, currencyId: "credits", amount: "-101" }],
        allowNegativeBalances: false
      }),
    /negative_balance_not_allowed/
  );
  assert.deepEqual(await repos.ledger.listBalancesByOwner(user()), [{ walletId: wallet.id, currencyId: "credits", amount: "100" }]);

  data.close();
});

test("data-backed business possession repositories keep Business-owned repository contracts", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  await data.migrate([...businessPossessionEntities]);
  const repos = createDataBusinessPossessionRepositories(data);

  const definition = await repos.inventory.createDefinition({
    key: "badge",
    displayName: "Badge",
    stackable: false,
    metadata: { color: "blue" }
  });
  const item = await repos.inventory.grant({
    definitionId: definition.id,
    owner: user(),
    quantity: 1,
    metadata: { source: "test" }
  });
  const entitlement = await repos.entitlements.grant({
    key: "Premium",
    subject: user(),
    expiresAt: "2026-07-01T00:00:00.000Z"
  });

  assert.equal((await repos.inventory.findDefinitionById(definition.id))?.metadata.color, "blue");
  assert.equal((await repos.inventory.listByOwner(user()))[0]?.id, item.id);
  assert.equal((await repos.entitlements.listBySubject(user()))[0]?.id, entitlement.id);

  await repos.entitlements.revoke(entitlement.id, "2026-06-03T00:00:00.000Z");
  assert.equal((await repos.entitlements.listBySubject(user())).length, 0);

  data.close();
});

test("data-backed business promotion repositories keep Business-owned repository contracts", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  await data.migrate([...businessPromotionEntities]);
  const repos = createDataBusinessPromotionRepositories(data);

  const coupon = await repos.coupons.create({
    code: "PROMO",
    effects: [{ type: "grant", grants: [{ type: "entitlement", key: "Premium" }] }],
    maxRedemptions: 2,
    policies: { refs: [{ name: "coupon.max-redemptions-total", config: { limit: 2 } }] }
  });
  await repos.coupons.recordRedemption(coupon.id, user());
  const updated = await repos.coupons.incrementRedemption(coupon.id);
  const giftCard = await repos.giftCards.create({
    code: "GIFT",
    couponId: coupon.id,
    prepaidValue: "500"
  });

  assert.equal((await repos.coupons.findByCode("PROMO"))?.id, coupon.id);
  assert.equal(await repos.coupons.countRedemptions({ couponId: coupon.id, subject: user() }), 1);
  assert.equal(updated.redeemedCount, 1);
  assert.equal((await repos.giftCards.findByCode("GIFT"))?.prepaidValue, "500");
  assert.equal((await repos.giftCards.markRedeemed(giftCard.id, "2026-06-03T12:00:00.000Z")).redeemedAt, "2026-06-03T12:00:00.000Z");

  data.close();
});

test("data-backed business commerce flow repositories keep Business-owned repository contracts", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  await data.migrate([...businessCommerceFlowEntities]);
  const repos = createDataBusinessCommerceFlowRepositories(data);

  const quote = await repos.quotes.create({
    subject: user(),
    productId: "product-1",
    optionKey: "card",
    requirements: [{ type: "payment.price", priceRef: "premium.monthly.usd" }],
    amounts: [{ priceRef: "premium.monthly.usd", currencyCode: "USD", amount: "999", decimals: 2 }],
    status: "open",
    expiresAt: "2026-06-03T12:00:00.000Z"
  });
  const purchase = await repos.purchases.create({
    subject: user(),
    productId: "product-1",
    optionKey: "card",
    quoteId: quote.id,
    status: "payment_required"
  });

  assert.equal((await repos.quotes.findById(quote.id))?.amounts[0]?.amount, "999");
  assert.equal((await repos.purchases.findByQuoteId(quote.id))?.id, purchase.id);

  const firstQuotePage = await repos.quotes.listBySubject(user(), { limit: 1 });
  assert.equal(firstQuotePage.items[0]?.id, quote.id);
  const firstPurchasePage = await repos.purchases.listBySubject(user(), { limit: 1 });
  assert.equal(firstPurchasePage.items[0]?.id, purchase.id);

  assert.equal((await repos.quotes.listOpenExpired("2026-06-03T12:00:00.000Z"))[0]?.id, quote.id);
  assert.equal((await repos.quotes.updateStatus(quote.id, "expired")).status, "expired");
  assert.equal(
    (await repos.purchases.updateStatus(purchase.id, "completed", "2026-06-03T11:00:00.000Z")).completedAt,
    "2026-06-03T11:00:00.000Z"
  );

  data.close();
});

test("data-backed business subscription repositories keep Business-owned repository contracts", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  await data.migrate([...businessSubscriptionEntities]);
  const repos = createDataBusinessSubscriptionRepositories(data);

  const subscription = await repos.subscriptions.create({
    subject: user(),
    planId: "plan-1",
    status: "active",
    startsAt: "2026-06-03T10:00:00.000Z",
    expiresAt: "2026-07-03T10:00:00.000Z",
    cancelAtPeriodEnd: false
  });

  assert.equal((await repos.subscriptions.findById(subscription.id))?.status, "active");
  assert.equal((await repos.subscriptions.listBySubject(user(), { limit: 1 })).items[0]?.id, subscription.id);
  assert.equal((await repos.subscriptions.listActiveBySubject(user()))[0]?.id, subscription.id);
  assert.equal((await repos.subscriptions.listActiveExpired("2026-07-03T10:00:00.000Z"))[0]?.id, subscription.id);

  const cancelled = await repos.subscriptions.update({
    id: subscription.id,
    status: "cancelled",
    cancelAtPeriodEnd: false,
    cancelledAt: "2026-06-10T10:00:00.000Z"
  });
  assert.equal(cancelled.cancelledAt, "2026-06-10T10:00:00.000Z");
  assert.equal((await repos.subscriptions.listActiveBySubject(user())).length, 0);

  data.close();
});

test("data-backed business read models keep Business-owned repository contracts", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  await data.migrate([...businessDataEntities]);
  const ledger = createDataBusinessLedgerRepositories(data);
  const possession = createDataBusinessPossessionRepositories(data);
  const subscriptions = createDataBusinessSubscriptionRepositories(data);
  const promotions = createDataBusinessPromotionRepositories(data);
  const reliability = createDataBusinessReliabilityRepositories(data);
  const readModels = createDataBusinessReadModelRepositories(data);

  const wallet = await ledger.wallets.create(user());
  await ledger.ledger.transact({
    transaction: { reason: "seed" },
    entries: [{ walletId: wallet.id, currencyId: "credits", amount: "25" }]
  });
  await possession.entitlements.grant({ subject: user(), key: "Premium" });
  await subscriptions.subscriptions.create({
    subject: user(),
    planId: "plan-1",
    status: "active",
    startsAt: "2026-06-03T00:00:00.000Z",
    expiresAt: "2026-07-03T00:00:00.000Z",
    cancelAtPeriodEnd: false
  });
  const coupon = await promotions.coupons.create({ code: "STATS", effects: [] });
  await promotions.coupons.recordRedemption(coupon.id, user());
  await reliability.outbox.append({
    type: "business.policy.denied",
    payload: { action: "product.purchase" },
    actor: user()
  });

  assert.equal((await readModels.readModels.balancesByOwner(user()))[0]?.amount, "25");
  assert.equal((await readModels.readModels.activeEntitlements(user()))[0]?.key, "Premium");
  assert.equal((await readModels.readModels.activeSubscriptions(user()))[0]?.planId, "plan-1");
  assert.equal((await readModels.readModels.couponStats(coupon.id)).redemptions, 1);
  assert.equal((await readModels.readModels.diagnostics()).policyDenialsByAction["product.purchase"], 1);

  data.close();
});

test("data-backed business reliability repositories keep Business-owned repository contracts", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  await data.migrate([...businessReliabilityEntities]);
  const repos = createDataBusinessReliabilityRepositories(data);

  const started = await repos.idempotency.create({
    scope: "product.purchase:product-1:credits",
    key: "request-1",
    status: "started"
  });
  assert.equal(started.status, "started");
  assert.equal((await repos.idempotency.find("product.purchase:product-1:credits", "request-1"))?.createdAt, started.createdAt);

  const completed = await repos.idempotency.complete("product.purchase:product-1:credits", "request-1", "{\"ok\":true}");
  assert.equal(completed.status, "completed");
  assert.equal(completed.responseJson, "{\"ok\":true}");

  const first = await repos.outbox.append({
    type: "business.policy.denied",
    payload: { action: "product.purchase" },
    actor: user()
  });
  const second = await repos.outbox.append({
    type: "subscription.renewed",
    payload: { subscriptionId: "sub-1" }
  });

  assert.equal(await repos.outbox.countPending(), 2);
  assert.deepEqual((await repos.outbox.listPending(10)).map((event) => event.id), [first.id, second.id]);
  await repos.outbox.markDispatched(first.id, "2026-06-03T12:00:00.000Z");
  assert.equal(await repos.outbox.countPending(), 1);
  assert.equal((await repos.outbox.listPending(10))[0]?.id, second.id);

  data.close();
});

test("ledger transaction updates balances atomically", async () => {
  const { core, services } = setup();
  const currency = await services.currencies.create({
    code: "credits",
    displayName: "Credits",
    decimals: 0
  });
  const wallet = await services.wallets.create(user());

  await services.ledger.transact({
    reason: "test",
    entries: [
      { walletId: wallet.id, currencyId: currency.id, amount: "100" },
      { walletId: wallet.id, currencyId: currency.id, amount: "-20" }
    ]
  });

  const balances = await services.wallets.balances(wallet.id);
  assert.equal(balances[0]?.amount, "80");
  await assert.rejects(() =>
    services.ledger.transact({
      reason: "invalid",
      entries: [{ walletId: wallet.id, currencyId: currency.id, amount: "10.5" }]
    })
  );
  await assert.rejects(() =>
    services.ledger.transact({
      reason: "negative",
      entries: [{ walletId: wallet.id, currencyId: currency.id, amount: "-1000" }]
    }),
    { code: "negative_balance_not_allowed" }
  );
  core.close();
});

test("ledger idempotency key prevents duplicate writes", async () => {
  const { core, services } = setup();
  const currency = await services.currencies.create({ code: "tokens", displayName: "Tokens", decimals: 0 });
  const wallet = await services.wallets.create(user());

  await services.ledger.transact({
    reason: "external",
    idempotencyKey: "provider:event:1",
    entries: [{ walletId: wallet.id, currencyId: currency.id, amount: "100" }]
  });
  await services.ledger.transact({
    reason: "external",
    idempotencyKey: "provider:event:1",
    entries: [{ walletId: wallet.id, currencyId: currency.id, amount: "100" }]
  });

  assert.equal((await services.wallets.balances(wallet.id))[0]?.amount, "100");
  core.close();
});

test("grant service applies product currencies inventory and entitlements", async () => {
  const { core, services } = setup();
  const currency = await services.currencies.create({
    code: "api_tokens",
    displayName: "API Tokens",
    decimals: 0
  });
  const definition = await services.inventory.createDefinition({
    key: "badge",
    displayName: "Badge",
    stackable: false,
    metadata: {}
  });
  const product = await services.products.create({
    key: "starter",
    displayName: "Starter",
    grants: [
      { type: "currency", currencyId: currency.id, amount: "50" },
      { type: "inventory", definitionId: definition.id, quantity: 1 },
      { type: "entitlement", key: "Premium", durationDays: 30 }
    ]
  });
  const { wallet, walletsByCurrencyId } = await walletFor(services, currency.id);

  await services.products.grantProduct(user(), product.id, { walletsByCurrencyId });

  assert.equal(wallet.owner.id, "user-1");
  assert.equal((await services.wallets.balances(wallet.id))[0]?.amount, "50");
  assert.equal((await services.inventory.list(user())).length, 1);
  assert.equal((await services.entitlements.list(user()))[0]?.key, "Premium");
  core.close();
});

test("currency grants require an explicit wallet destination", async () => {
  const { core, services } = setup();
  const currency = await services.currencies.create({
    code: "stars",
    displayName: "Stars",
    decimals: 0
  });
  const product = await services.products.create({
    key: "stars-pack",
    displayName: "Stars Pack",
    grants: [{ type: "currency", currencyId: currency.id, amount: "10" }]
  });

  await assert.rejects(() => services.products.grantProduct(user(), product.id), { code: "wallet_resolution_required" });
  assert.equal((await services.wallets.list(user())).length, 0);
  core.close();
});

test("product purchase can spend multiple wallet currencies in one acquisition option", async () => {
  const { core, services } = setup();
  const credits = await services.currencies.create({ code: "credits", displayName: "Credits", decimals: 0 });
  const tickets = await services.currencies.create({ code: "tickets", displayName: "Tickets", decimals: 0 });
  const creditsWallet = await services.wallets.create(user());
  const ticketsWallet = await services.wallets.create(user());
  await services.ledger.transact({
    reason: "seed",
    entries: [
      { walletId: creditsWallet.id, currencyId: credits.id, amount: "1000" },
      { walletId: ticketsWallet.id, currencyId: tickets.id, amount: "5" }
    ]
  });
  const product = await services.products.create({
    key: "premium-combo",
    displayName: "Premium Combo",
    grants: [{ type: "entitlement", key: "Premium", durationDays: 30 }],
    acquisitionOptions: [
      {
        key: "credits-and-tickets",
        requirements: [
          { type: "wallet.currency", currencyId: credits.id, amount: "500" },
          { type: "wallet.currency", currencyId: tickets.id, amount: "2" }
        ]
      }
    ]
  });

  const result = await services.products.purchase(user(), product.id, {
    optionKey: "credits-and-tickets",
    spendWalletsByCurrencyId: {
      [credits.id]: creditsWallet.id,
      [tickets.id]: ticketsWallet.id
    }
  });

  assert.equal(result.status, "completed");
  assert.equal(await balanceAmount(services, creditsWallet.id, credits.id), "500");
  assert.equal(await balanceAmount(services, ticketsWallet.id, tickets.id), "3");
  assert.equal((await services.entitlements.list(user()))[0]?.key, "Premium");
  core.close();
});

test("product purchase can choose between composite wallet cost or another currency", async () => {
  const { core, services } = setup();
  const credits = await services.currencies.create({ code: "credits", displayName: "Credits", decimals: 0 });
  const tickets = await services.currencies.create({ code: "tickets", displayName: "Tickets", decimals: 0 });
  const gems = await services.currencies.create({ code: "gems", displayName: "Gems", decimals: 0 });
  const creditsWallet = await services.wallets.create(user());
  const ticketsWallet = await services.wallets.create(user());
  const gemsWallet = await services.wallets.create(user());
  await services.ledger.transact({
    reason: "seed",
    entries: [
      { walletId: creditsWallet.id, currencyId: credits.id, amount: "500" },
      { walletId: ticketsWallet.id, currencyId: tickets.id, amount: "2" },
      { walletId: gemsWallet.id, currencyId: gems.id, amount: "100" }
    ]
  });
  const product = await services.products.create({
    key: "badge-choice",
    displayName: "Badge Choice",
    grants: [{ type: "entitlement", key: "BadgeOwner" }],
    acquisitionOptions: [
      {
        key: "credits-and-tickets",
        requirements: [
          { type: "wallet.currency", currencyId: credits.id, amount: "500" },
          { type: "wallet.currency", currencyId: tickets.id, amount: "2" }
        ]
      },
      {
        key: "gems",
        requirements: [{ type: "wallet.currency", currencyId: gems.id, amount: "100" }]
      }
    ]
  });

  await services.products.purchase(user(), product.id, {
    optionKey: "gems",
    spendWalletsByCurrencyId: { [gems.id]: gemsWallet.id }
  });

  assert.equal(await balanceAmount(services, creditsWallet.id, credits.id), "500");
  assert.equal(await balanceAmount(services, ticketsWallet.id, tickets.id), "2");
  assert.equal(await balanceAmount(services, gemsWallet.id, gems.id), "0");
  assert.equal((await services.entitlements.list(user()))[0]?.key, "BadgeOwner");
  core.close();
});

test("product purchase with payment price creates a quote and does not grant before settlement", async () => {
  const { core, services } = setup();
  await services.prices.create({
    key: "premium.monthly.usd",
    currencyCode: "USD",
    amount: "999",
    decimals: 2,
    active: true
  });
  const product = await services.products.create({
    key: "premium-monthly",
    displayName: "Premium Monthly",
    grants: [{ type: "entitlement", key: "Premium", durationDays: 30 }],
    acquisitionOptions: [
      {
        key: "card-usd",
        requirements: [{ type: "payment.price", priceRef: "premium.monthly.usd" }]
      }
    ]
  });

  const result = await services.products.purchase(user(), product.id, { optionKey: "card-usd" });

  assert.equal(result.status, "payment_required");
  assert.equal(result.quote.amounts[0]?.currencyCode, "USD");
  assert.equal(result.quote.amounts[0]?.amount, "999");
  assert.equal((await services.entitlements.list(user())).length, 0);
  core.close();
});

test("payment settlement completes purchase and applies grants idempotently", async () => {
  const { core, business, services } = setup();
  await services.prices.create({
    key: "premium.yearly.usd",
    currencyCode: "USD",
    amount: "9900",
    decimals: 2,
    active: true
  });
  const product = await services.products.create({
    key: "premium-yearly-payment",
    displayName: "Premium Yearly",
    grants: [{ type: "entitlement", key: "Premium", durationDays: 365 }],
    acquisitionOptions: [
      {
        key: "card-usd",
        requirements: [{ type: "payment.price", priceRef: "premium.yearly.usd" }]
      }
    ]
  });
  const result = await services.products.purchase(user(), product.id, { optionKey: "card-usd" });
  assert.equal(result.status, "payment_required");

  const first = await services.purchases.settlePayment(result.quote.id, { idempotencyKey: "stripe:event:1" });
  const second = await services.purchases.settlePayment(result.quote.id, { idempotencyKey: "stripe:event:1" });

  assert.equal(first.purchase.status, "completed");
  assert.equal(second.purchase.id, first.purchase.id);
  assert.equal((await services.entitlements.list(user())).length, 1);
  assert.equal((await services.purchases.list(user())).items.length, 1);
  assert.equal((await services.purchases.quotes(user())).items[0]?.status, "completed");
  const events = await business.outbox.listPending();
  assert.ok(events.some((event) => event.type === "purchase.completed"));
  assert.ok(events.some((event) => event.type === "quote.completed"));
  core.close();
});

test("expired payment quote cannot be settled and can be expired by worker", async () => {
  const { core, business, services } = setup();
  await services.prices.create({
    key: "expired.usd",
    currencyCode: "USD",
    amount: "100",
    decimals: 2,
    active: true
  });
  const product = await services.products.create({
    key: "expired-product",
    displayName: "Expired Product",
    grants: [{ type: "entitlement", key: "LateAccess" }],
    acquisitionOptions: [
      {
        key: "card-usd",
        requirements: [{ type: "payment.price", priceRef: "expired.usd" }]
      }
    ]
  });
  const result = await services.products.purchase(user(), product.id, { optionKey: "card-usd", quoteTtlMs: -1 });
  assert.equal(result.status, "payment_required");

  await assert.rejects(() => services.purchases.settlePayment(result.quote.id, { idempotencyKey: "provider:late" }), { code: "quote_expired" });
  assert.equal((await services.purchases.quotes(user())).items[0]?.status, "open");
  assert.equal(await services.purchases.expireOpenQuotes(), 1);
  assert.equal((await services.purchases.quotes(user())).items[0]?.status, "expired");
  assert.equal((await services.purchases.list(user())).items[0]?.status, "cancelled");
  assert.ok((await business.outbox.listPending()).some((event) => event.type === "purchase.failed"));
  assert.equal((await services.entitlements.list(user())).length, 0);
  core.close();
});

test("purchase policies can limit option purchases per subject", async () => {
  const { core, services } = setup();
  const credits = await services.currencies.create({ code: "limited_credits", displayName: "Limited Credits", decimals: 0 });
  const wallet = await services.wallets.create(user());
  await services.ledger.transact({
    reason: "seed",
    entries: [{ walletId: wallet.id, currencyId: credits.id, amount: "1000" }]
  });
  const product = await services.products.create({
    key: "limited-option",
    displayName: "Limited Option",
    grants: [{ type: "entitlement", key: "Limited" }],
    acquisitionOptions: [
      {
        key: "credits",
        requirements: [{ type: "wallet.currency", currencyId: credits.id, amount: "100" }],
        policies: { refs: [{ name: "product.option.max-purchases-per-subject", config: { limit: 1 } }] }
      }
    ]
  });

  await services.products.purchase(user(), product.id, {
    optionKey: "credits",
    spendWalletsByCurrencyId: { [credits.id]: wallet.id }
  });
  await assert.rejects(
    () =>
      services.products.purchase(user(), product.id, {
        optionKey: "credits",
        spendWalletsByCurrencyId: { [credits.id]: wallet.id }
      }),
    { code: "product_option_purchase_limit_reached" }
  );
  core.close();
});

test("purchase policies can restrict wallet currencies per option", async () => {
  const { core, services } = setup();
  const credits = await services.currencies.create({ code: "allowed_credits", displayName: "Allowed Credits", decimals: 0 });
  const tickets = await services.currencies.create({ code: "blocked_tickets", displayName: "Blocked Tickets", decimals: 0 });
  const wallet = await services.wallets.create(user());
  await services.ledger.transact({
    reason: "seed",
    entries: [{ walletId: wallet.id, currencyId: tickets.id, amount: "5" }]
  });
  const product = await services.products.create({
    key: "currency-policy",
    displayName: "Currency Policy",
    grants: [],
    acquisitionOptions: [
      {
        key: "tickets",
        requirements: [{ type: "wallet.currency", currencyId: tickets.id, amount: "1" }],
        policies: { refs: [{ name: "product.option.currency-allowed", config: { currencyIds: [credits.id] } }] }
      }
    ]
  });

  await assert.rejects(
    () =>
      services.products.purchase(user(), product.id, {
        optionKey: "tickets",
        spendWalletsByCurrencyId: { [tickets.id]: wallet.id }
      }),
    { code: "product_option_currency_not_allowed" }
  );
  core.close();
});

test("coupon and gift card reuse grant redemption logic", async () => {
  const { core, business, services } = setup();
  const currency = await services.currencies.create({
    code: "gems",
    displayName: "Gems",
    decimals: 0
  });
  const coupon = await services.coupons.create({
    code: "GIFT-100",
    effects: [
      {
        type: "grant",
        grants: [{ type: "currency", currencyId: currency.id, amount: "100" }]
      }
    ],
    maxRedemptions: 1
  });
  await business.giftCards.create({
    code: "GIFT-100",
    couponId: coupon.id,
    prepaidValue: "100"
  });
  const { wallet, walletsByCurrencyId } = await walletFor(services, currency.id);

  await services.giftCards.redeem(user(), "GIFT-100", { walletsByCurrencyId });
  assert.equal((await services.wallets.balances(wallet.id))[0]?.amount, "100");
  await assert.rejects(() => services.giftCards.redeem(user(), "GIFT-100", { walletsByCurrencyId }));
  core.close();
});

test("coupon idempotency prevents duplicate grants", async () => {
  const { core, services } = setup();
  const currency = await services.currencies.create({ code: "coins", displayName: "Coins", decimals: 0 });
  await services.coupons.create({
    code: "ONCE",
    effects: [{ type: "grant", grants: [{ type: "currency", currencyId: currency.id, amount: "25" }] }]
  });
  const { wallet, walletsByCurrencyId } = await walletFor(services, currency.id);

  await services.coupons.redeem(user(), "ONCE", { idempotencyKey: "redeem-once", walletsByCurrencyId });
  await services.coupons.redeem(user(), "ONCE", { idempotencyKey: "redeem-once", walletsByCurrencyId });

  assert.equal((await services.wallets.balances(wallet.id))[0]?.amount, "25");
  core.close();
});

test("unsupported coupon effects roll back redemption", async () => {
  const { core, services } = setup();
  await services.coupons.create({
    code: "DISCOUNT",
    effects: [{ type: "discount", percentOff: 10 }]
  });

  await assert.rejects(() => services.coupons.redeem(user(), "DISCOUNT"), { code: "coupon_discount_requires_checkout_module" });
  const coupon = await services.coupons.create({
    code: "GRANT-AFTER",
    effects: [{ type: "duration", durationDays: 10 }]
  });
  await assert.rejects(() => services.coupons.redeem(user(), "GRANT-AFTER"), { code: "coupon_duration_requires_subscription_context" });
  assert.equal(await services.readModels.couponStats(coupon.id).then((stats) => stats.redemptions), 0);
  core.close();
});

test("business policies can deny configured coupon redemption", async () => {
  const { core, services } = setup();
  const currency = await services.currencies.create({
    code: "credits",
    displayName: "Credits",
    decimals: 0
  });
  services.policies.register(
    defineBusinessPolicy<{ blockedSubjectId: string }>("subject.not-blocked", {
      validateConfig(config) {
        if (!config || typeof config !== "object" || typeof (config as { blockedSubjectId?: unknown }).blockedSubjectId !== "string") {
          throw new Error("blockedSubjectId is required");
        }
        return config as { blockedSubjectId: string };
      },
      evaluate(ctx, config) {
        return ctx.subject.id === config.blockedSubjectId
          ? { allowed: false, reason: "subject_blocked_for_coupon" }
          : { allowed: true };
      }
    })
  );
  await services.coupons.create({
    code: "PRIVATE",
    effects: [
      {
        type: "grant",
        grants: [{ type: "currency", currencyId: currency.id, amount: "100" }]
      }
    ],
    policies: {
      refs: [{ name: "subject.not-blocked", config: { blockedSubjectId: "user-1" } }]
    }
  });

  await assert.rejects(() => services.coupons.redeem(user(), "PRIVATE"), { code: "subject_blocked_for_coupon" });
  assert.equal((await services.wallets.list(user())).length, 0);
  core.close();
});

test("business policy sets support any mode and advisory policies", async () => {
  const { core, services } = setup();
  const currency = await services.currencies.create({
    code: "tickets",
    displayName: "Tickets",
    decimals: 0
  });
  services.policies.register(
    defineBusinessPolicy("always-deny", {
      evaluate() {
        return { allowed: false, reason: "always_denied" };
      }
    })
  );
  services.policies.register(
    defineBusinessPolicy("always-allow", {
      evaluate() {
        return { allowed: true };
      }
    })
  );
  const product = await services.products.create({
    key: "event-ticket",
    displayName: "Event Ticket",
    grants: [{ type: "currency", currencyId: currency.id, amount: "1" }],
    policies: {
      mode: "any",
      refs: [
        { name: "always-deny" },
        { name: "always-allow" },
        { name: "always-deny", mode: "advisory" }
      ]
    }
  });
  const { wallet, walletsByCurrencyId } = await walletFor(services, currency.id);

  await services.products.grantProduct(user(), product.id, { walletsByCurrencyId });
  assert.equal((await services.wallets.balances(wallet.id))[0]?.amount, "1");
  core.close();
});

test("business route policy middleware protects application routes", async () => {
  const { core, business, services } = setup();
  await services.entitlements.grant(user(), "Premium");
  const middleware = requireBusinessPolicy({
    services,
    repositories: business,
    policies: { refs: [{ name: "subject.has-entitlement", config: { key: "Premium" } }] },
    target: { id: "GET /reports", key: "reports.read" },
    subjectResolver: () => ({ subject: user() })
  });
  const deniedMiddleware = requireBusinessPolicy({
    services,
    repositories: business,
    policies: { refs: [{ name: "subject.has-entitlement", config: { key: "Admin" } }] },
    target: { id: "GET /admin", key: "admin.read" },
    subjectResolver: () => ({ subject: user() })
  });

  const allowedError = await runMiddleware(middleware);
  assert.equal(allowedError, undefined);

  const deniedError = await runMiddleware(deniedMiddleware);
  assert.equal((deniedError as { code?: string }).code, "subject_missing_entitlement");
  assert.equal((deniedError as { statusCode?: number }).statusCode, 403);
  assert.ok((await business.outbox.listPending()).some((event) => event.type === "business.policy.denied"));
  core.close();
});

test("business route policy middleware requires explicit subject resolution", async () => {
  const { core, business, services } = setup();
  const middleware = requireBusinessPolicy({
    services,
    repositories: business,
    policies: { refs: [{ name: "subject.has-entitlement", config: { key: "Premium" } }] },
    target: { id: "GET /reports", key: "reports.read" }
  });

  const error = await runMiddleware(middleware);
  assert.equal((error as { code?: string }).code, "business_policy_subject_resolver_required");
  assert.equal((error as { statusCode?: number }).statusCode, 500);
  core.close();
});

test("standard plan group policy blocks duplicate active subscriptions", async () => {
  const { core, services } = setup();
  const first = await services.subscriptions.createPlan({
    key: "premium-monthly",
    groupKey: "premium",
    displayName: "Premium Monthly",
    grants: []
  });
  const second = await services.subscriptions.createPlan({
    key: "premium-yearly",
    groupKey: "premium",
    displayName: "Premium Yearly",
    grants: [],
    policies: { refs: [{ name: "plan.only-one-active-per-group" }] }
  });

  await services.subscriptions.create(user(), first.id);
  await assert.rejects(() => services.subscriptions.create(user(), second.id), { code: "plan_group_active_subscription_exists" });
  core.close();
});

test("subscription renewal extends period and is idempotent", async () => {
  const { core, services } = setup();
  const plan = await services.subscriptions.createPlan({
    key: "renewable-monthly",
    groupKey: "renewable",
    displayName: "Renewable Monthly",
    durationDays: 30,
    grants: [{ type: "entitlement", key: "RenewablePremium", durationDays: 30 }]
  });
  const subscription = await services.subscriptions.create(user(), plan.id);
  const cancelled = await services.subscriptions.cancelAtPeriodEnd(user(), subscription.id);
  assert.equal(cancelled.cancelAtPeriodEnd, true);

  const renewed = await services.subscriptions.renew(user(), subscription.id, { idempotencyKey: "renew-once" });
  const renewedAgain = await services.subscriptions.renew(user(), subscription.id, { idempotencyKey: "renew-once" });

  assert.equal(renewed.id, renewedAgain.id);
  assert.equal(renewed.cancelAtPeriodEnd, false);
  assert.equal(renewed.cancelledAt, undefined);
  assert.ok(renewed.expiresAt && subscription.expiresAt && renewed.expiresAt > subscription.expiresAt);
  assert.equal((await services.entitlements.list(user())).length, 2);
  core.close();
});

test("subscription cancel at period end remains active until expiration worker", async () => {
  const { core, business, services } = setup();
  const plan = await services.subscriptions.createPlan({
    key: "period-end",
    displayName: "Period End",
    durationDays: 1,
    grants: []
  });
  const subscription = await services.subscriptions.create(user(), plan.id);

  const cancelScheduled = await services.subscriptions.cancelAtPeriodEnd(user(), subscription.id);
  assert.equal(cancelScheduled.status, "active");
  assert.equal(cancelScheduled.cancelAtPeriodEnd, true);

  await business.subscriptions.update({
    id: subscription.id,
    expiresAt: new Date(Date.now() - 1000).toISOString()
  });
  assert.equal(await services.subscriptions.expireDue(), 1);
  const page = await services.subscriptions.list(user());
  assert.equal(page.items[0]?.status, "expired");
  assert.equal(page.items[0]?.cancelAtPeriodEnd, false);
  core.close();
});

test("subscription lists use stable cursor pagination", async () => {
  const { core, services } = setup();
  const plans = await Promise.all([
    services.subscriptions.createPlan({ key: "cursor-a", displayName: "Cursor A", grants: [] }),
    services.subscriptions.createPlan({ key: "cursor-b", displayName: "Cursor B", grants: [] }),
    services.subscriptions.createPlan({ key: "cursor-c", displayName: "Cursor C", grants: [] })
  ]);

  for (const plan of plans) {
    await services.subscriptions.create(user(), plan.id);
  }

  const first = await services.subscriptions.list(user(), { limit: 2 });
  assert.equal(first.items.length, 2);
  assert.ok(first.nextCursor);
  const second = await services.subscriptions.list(user(), { limit: 2, cursor: first.nextCursor });
  assert.equal(second.items.length, 1);
  assert.equal(second.nextCursor, undefined);
  assert.notEqual(first.items[0]?.id, second.items[0]?.id);
  core.close();
});

test("outbox dispatches pending business events", async () => {
  const { core, services, business } = setup();
  await services.currencies.create({ code: "points", displayName: "Points", decimals: 0 });

  assert.equal(await business.outbox.countPending(), 1);
  assert.equal(await services.outbox.dispatchPending(), 1);
  assert.equal(await business.outbox.countPending(), 0);
  core.close();
});
