import assert from "node:assert/strict";
import test from "node:test";
import { PersistentEventBus } from "../src/core/services/event-bus.js";
import { SQLiteConnection } from "../src/infrastructure/sqlite/database.js";
import { SQLiteEventRepository } from "../src/infrastructure/sqlite/sqlite-event-repository.js";
import {
  createBusinessServices,
  defineBusinessPolicy,
  formatAmount,
  parseAmount,
  SQLiteBusinessPersistence,
  type SubjectReference
} from "../packages/foundry-business/src/index.js";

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

test("amount helpers parse and format minor units", () => {
  assert.equal(parseAmount("10.50", { decimals: 2 }), "1050");
  assert.equal(formatAmount("1050", { decimals: 2 }), "10.50");
  assert.equal(parseAmount("1.23456789", { decimals: 8 }), "123456789");
  assert.equal(formatAmount("1000000000000000000", { decimals: 18 }, { trimTrailingZeros: true }), "1");
  assert.throws(() => parseAmount("10.999", { decimals: 2 }));
  assert.throws(() => parseAmount("1e18", { decimals: 0 }));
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

test("outbox dispatches pending business events", async () => {
  const { core, services, business } = setup();
  await services.currencies.create({ code: "points", displayName: "Points", decimals: 0 });

  assert.equal(await business.outbox.countPending(), 1);
  assert.equal(await services.outbox.dispatchPending(), 1);
  assert.equal(await business.outbox.countPending(), 0);
  core.close();
});
