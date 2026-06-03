import { randomBytes } from "node:crypto";
import express from "express";
import { createFoundryIdentityPreset } from "foundry-identity";
import {
  createBusinessModule,
  type BusinessModule,
  type PaymentCheckout,
  type PaymentProviderAdapter,
  type Quote,
  type SubjectReference
} from "foundry-business";

const subject: SubjectReference = { type: "user", id: "demo-user" };

function encryptionKeyFromEnv(): Buffer {
  const value = process.env.ENCRYPTION_KEY_HEX;
  return value ? Buffer.from(value, "hex") : randomBytes(32);
}

interface FakeWebhookPayload {
  quoteId: string;
  eventId?: string;
  paid?: boolean;
}

class FakePaymentAdapter implements PaymentProviderAdapter<FakeWebhookPayload> {
  name = "fake-payment";

  async createCheckout(quote: Quote): Promise<PaymentCheckout> {
    return {
      provider: this.name,
      providerReference: `fake_checkout_${quote.id}`,
      redirectUrl: `/example/fake-checkout?quoteId=${encodeURIComponent(quote.id)}`,
      metadata: {
        quoteId: quote.id,
        amounts: quote.amounts
      }
    };
  }

  async verifyWebhook(payload: FakeWebhookPayload) {
    if (!payload.quoteId) {
      throw new Error("quoteId is required");
    }

    const eventId = payload.eventId ?? `manual:${payload.quoteId}`;
    return {
      provider: this.name,
      providerReference: eventId,
      quoteId: payload.quoteId,
      paid: payload.paid ?? true,
      idempotencyKey: `fake-payment:${eventId}`,
      metadata: {
        raw: payload
      }
    };
  }
}

const foundry = await createFoundryIdentityPreset({
  databasePath: process.env.DATABASE_PATH ?? "business-pricing-adapters.sqlite",
  encryptionKey: encryptionKeyFromEnv()
});

const businessModule = createBusinessModule({
  sqlite: {
    path: process.env.BUSINESS_DATABASE_PATH ?? "business-pricing-adapters.sqlite"
  }
});
const fakePayments = new FakePaymentAdapter();

await foundry.register(businessModule);
await foundry.start();
foundry.app.use(express.json());

const business = requireBusinessModule(businessModule);
const demo = await bootstrapDemoCatalog(business);

foundry.app.get("/example/catalog", (_req, res) => {
  res.json({
    subject,
    product: demo.product,
    prices: [demo.usdPrice],
    wallets: {
      creditsWalletId: demo.creditsWallet.id,
      ticketsWalletId: demo.ticketsWallet.id,
      gemsWalletId: demo.gemsWallet.id
    }
  });
});

foundry.app.get("/example/state", async (_req, res, next) => {
  try {
    const purchases = await business.services.purchases.list(subject);
    const quotes = await business.services.purchases.quotes(subject);
    res.json({
      balances: await business.services.wallets.balancesByOwner(subject),
      entitlements: await business.services.entitlements.list(subject),
      purchases,
      quotes
    });
  } catch (error) {
    next(error);
  }
});

foundry.app.post("/example/purchase/internal", async (req, res, next) => {
  try {
    const optionKey = typeof req.body.optionKey === "string" ? req.body.optionKey : "credits-and-tickets";
    const spendWalletsByCurrencyId =
      optionKey === "gems"
        ? { [demo.gems.id]: demo.gemsWallet.id }
        : {
            [demo.credits.id]: demo.creditsWallet.id,
            [demo.tickets.id]: demo.ticketsWallet.id
          };

    const result = await business.services.products.purchase(subject, demo.product.id, {
      optionKey,
      idempotencyKey: typeof req.body.idempotencyKey === "string" ? req.body.idempotencyKey : undefined,
      spendWalletsByCurrencyId
    });

    res.json(result);
  } catch (error) {
    next(error);
  }
});

foundry.app.post("/example/checkout", async (req, res, next) => {
  try {
    const result = await business.services.products.purchase(subject, demo.product.id, {
      optionKey: "card-usd",
      idempotencyKey: typeof req.body.idempotencyKey === "string" ? req.body.idempotencyKey : undefined
    });

    if (result.status !== "payment_required") {
      throw new Error("Expected payment_required result");
    }

    const checkout = await fakePayments.createCheckout(result.quote);
    res.json({ result, checkout });
  } catch (error) {
    next(error);
  }
});

foundry.app.post("/example/webhook/fake-payment", async (req, res, next) => {
  try {
    const verified = await fakePayments.verifyWebhook(req.body);
    if (!verified.paid) {
      res.json({ ignored: true, verified });
      return;
    }

    const settlement = await business.services.purchases.settlePayment(verified.quoteId, {
      idempotencyKey: verified.idempotencyKey
    });

    res.json({ verified, settlement });
  } catch (error) {
    next(error);
  }
});

foundry.app.post("/example/expire-quotes", async (_req, res, next) => {
  try {
    res.json({ expired: await business.services.purchases.expireOpenQuotes() });
  } catch (error) {
    next(error);
  }
});

function requireBusinessModule(module: BusinessModule): Required<Pick<BusinessModule, "services" | "repositories">> {
  if (!module.services || !module.repositories) {
    throw new Error("Business module is not registered");
  }
  return { services: module.services, repositories: module.repositories };
}

async function bootstrapDemoCatalog(business: Required<Pick<BusinessModule, "services" | "repositories">>) {
  const suffix = randomBytes(4).toString("hex");
  const credits = await business.services.currencies.create({ code: `credits_${suffix}`, displayName: "Credits", decimals: 0 });
  const tickets = await business.services.currencies.create({ code: `tickets_${suffix}`, displayName: "Tickets", decimals: 0 });
  const gems = await business.services.currencies.create({ code: `gems_${suffix}`, displayName: "Gems", decimals: 0 });

  const creditsWallet = await business.services.wallets.create(subject);
  const ticketsWallet = await business.services.wallets.create(subject);
  const gemsWallet = await business.services.wallets.create(subject);

  await business.services.ledger.transact({
    reason: "example.seed",
    entries: [
      { walletId: creditsWallet.id, currencyId: credits.id, amount: "1000" },
      { walletId: ticketsWallet.id, currencyId: tickets.id, amount: "10" },
      { walletId: gemsWallet.id, currencyId: gems.id, amount: "250" }
    ],
    actor: subject
  });

  const usdPrice = await business.services.prices.create({
    key: `premium.monthly.usd.${suffix}`,
    currencyCode: "USD",
    amount: "999",
    decimals: 2,
    active: true
  });

  const product = await business.services.products.create({
    key: `premium-pack.${suffix}`,
    displayName: "Premium Pack",
    grants: [{ type: "entitlement", key: "Premium", durationDays: 30 }],
    acquisitionOptions: [
      {
        key: "credits-and-tickets",
        displayName: "500 credits + 2 tickets",
        requirements: [
          { type: "wallet.currency", currencyId: credits.id, amount: "500" },
          { type: "wallet.currency", currencyId: tickets.id, amount: "2" }
        ]
      },
      {
        key: "gems",
        displayName: "100 gems",
        requirements: [{ type: "wallet.currency", currencyId: gems.id, amount: "100" }]
      },
      {
        key: "card-usd",
        displayName: "$9.99 card payment",
        requirements: [{ type: "payment.price", priceRef: usdPrice.key }]
      }
    ]
  });

  return { credits, tickets, gems, creditsWallet, ticketsWallet, gemsWallet, usdPrice, product };
}

const port = Number(process.env.PORT ?? 4200);
foundry.app.listen(port, () => {
  console.info(`Foundry Business pricing/adapters example listening on http://localhost:${port}`);
});
