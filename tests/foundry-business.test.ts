import assert from "node:assert/strict";
import test from "node:test";
import { PersistentEventBus } from "../src/core/services/event-bus.js";
import { SQLiteConnection } from "../src/infrastructure/sqlite/database.js";
import { SQLiteEventRepository } from "../src/infrastructure/sqlite/sqlite-event-repository.js";
import { createBusinessServices, defineBusinessPolicy, SQLiteBusinessPersistence } from "../packages/foundry-business/src/index.js";

function setup() {
  const core = new SQLiteConnection({ path: ":memory:" });
  const business = new SQLiteBusinessPersistence(core.db);
  const events = new PersistentEventBus(new SQLiteEventRepository(core.db));
  const services = createBusinessServices(business, events);
  return { core, business, services };
}

test("ledger transaction updates balances atomically", async () => {
  const { core, services } = setup();
  const currency = await services.currencies.create({
    code: "credits",
    displayName: "Credits",
    decimals: 0
  });
  const wallet = await services.wallets.create("user-1");

  await services.ledger.transact({
    reason: "test",
    entries: [
      { walletId: wallet.id, currencyId: currency.id, amount: "100" },
      { walletId: wallet.id, currencyId: currency.id, amount: "-20" }
    ]
  });

  const balances = await services.wallets.balances(wallet.id);
  assert.equal(balances[0]?.amount, "80");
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

  await services.products.grantProduct("user-1", product.id);

  const wallet = (await services.wallets.list("user-1"))[0];
  assert.equal((await services.wallets.balances(wallet.id))[0]?.amount, "50");
  assert.equal((await services.inventory.list("user-1")).length, 1);
  assert.equal((await services.entitlements.list("user-1"))[0]?.key, "Premium");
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

  await services.giftCards.redeem("user-1", "GIFT-100");
  const wallet = (await services.wallets.list("user-1"))[0];
  assert.equal((await services.wallets.balances(wallet.id))[0]?.amount, "100");
  await assert.rejects(() => services.giftCards.redeem("user-1", "GIFT-100"));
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
        return ctx.subjectId === config.blockedSubjectId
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

  await assert.rejects(() => services.coupons.redeem("user-1", "PRIVATE"), { code: "subject_blocked_for_coupon" });
  assert.equal((await services.wallets.list("user-1")).length, 0);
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

  await services.products.grantProduct("user-1", product.id);
  const wallet = (await services.wallets.list("user-1"))[0];
  assert.equal((await services.wallets.balances(wallet.id))[0]?.amount, "1");
  core.close();
});
