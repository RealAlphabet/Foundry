import assert from "node:assert/strict";
import test from "node:test";
import type { BusinessRepositories, SubjectReference } from "../../packages/foundry-business/src/index.js";

export interface BusinessRepositoryContractContext {
  repositories: BusinessRepositories;
  close(): void | Promise<void>;
}

export function runBusinessRepositoryContractTests(
  name: string,
  createContext: () => BusinessRepositoryContractContext | Promise<BusinessRepositoryContractContext>
): void {
  test(`${name}: transactions roll back multi-repository writes`, async () => {
    const ctx = await createContext();
    try {
      await assert.rejects(() =>
        ctx.repositories.transactions.run(async (tx) => {
          await tx.currencies.create({
            code: "rollback_credits",
            displayName: "Rollback Credits",
            decimals: 0,
            transferable: true
          });
          throw new Error("rollback");
        })
      );

      assert.equal(await ctx.repositories.currencies.findByCode("rollback_credits"), null);
    } finally {
      await ctx.close();
    }
  });

  test(`${name}: ledger is idempotent and prevents partial negative balance writes`, async () => {
    const ctx = await createContext();
    try {
      const subject = user("ledger-user");
      const currency = await ctx.repositories.currencies.create({
        code: "contract_tokens",
        displayName: "Contract Tokens",
        decimals: 0,
        transferable: true
      });
      const wallet = await ctx.repositories.wallets.create(subject);

      await ctx.repositories.ledger.transact({
        transaction: { reason: "seed", idempotencyKey: "ledger:seed" },
        entries: [{ walletId: wallet.id, currencyId: currency.id, amount: "100" }]
      });
      await ctx.repositories.ledger.transact({
        transaction: { reason: "seed", idempotencyKey: "ledger:seed" },
        entries: [{ walletId: wallet.id, currencyId: currency.id, amount: "100" }]
      });

      assert.equal((await ctx.repositories.ledger.listBalances(wallet.id))[0]?.amount, "100");
      await assert.rejects(() =>
        ctx.repositories.ledger.transact({
          transaction: { reason: "negative" },
          entries: [{ walletId: wallet.id, currencyId: currency.id, amount: "-1000" }]
        })
      );
      assert.equal((await ctx.repositories.ledger.listBalances(wallet.id))[0]?.amount, "100");
    } finally {
      await ctx.close();
    }
  });

  test(`${name}: subject-scoped purchase and quote pagination is cursor based`, async () => {
    const ctx = await createContext();
    try {
      const subject = user("buyer");
      const other = user("other");
      const product = await ctx.repositories.products.create({
        key: "contract-product",
        displayName: "Contract Product",
        grants: []
      });

      for (let index = 0; index < 3; index += 1) {
        const quote = await ctx.repositories.quotes.create({
          subject,
          productId: product.id,
          optionKey: `card-${index}`,
          requirements: [{ type: "payment.price", priceRef: `price-${index}` }],
          amounts: [{ priceRef: `price-${index}`, currencyCode: "USD", amount: "100", decimals: 2 }],
          status: "open",
          expiresAt: new Date(Date.now() + 60_000).toISOString()
        });
        await ctx.repositories.purchases.create({
          subject,
          productId: product.id,
          optionKey: quote.optionKey,
          quoteId: quote.id,
          status: "payment_required"
        });
      }

      await ctx.repositories.purchases.create({
        subject: other,
        productId: product.id,
        optionKey: "other",
        status: "completed",
        completedAt: new Date().toISOString()
      });

      const purchasesPage1 = await ctx.repositories.purchases.listBySubject(subject, { limit: 2 });
      assert.equal(purchasesPage1.items.length, 2);
      assert.ok(purchasesPage1.nextCursor);

      const purchasesPage2 = await ctx.repositories.purchases.listBySubject(subject, {
        limit: 2,
        cursor: purchasesPage1.nextCursor
      });
      assert.equal(purchasesPage2.items.length, 1);
      assert.equal(purchasesPage2.nextCursor, undefined);
      assert.ok(purchasesPage1.items.every((purchase) => purchase.subject.id === subject.id));
      assert.ok(purchasesPage2.items.every((purchase) => purchase.subject.id === subject.id));

      const quotesPage = await ctx.repositories.quotes.listBySubject(subject, { limit: 2 });
      assert.equal(quotesPage.items.length, 2);
      assert.ok(quotesPage.nextCursor);
    } finally {
      await ctx.close();
    }
  });

  test(`${name}: subscription lifecycle fields and expiration queries are persisted`, async () => {
    const ctx = await createContext();
    try {
      const subject = user("subscriber");
      const plan = await ctx.repositories.plans.create({
        key: "contract-plan",
        displayName: "Contract Plan",
        durationDays: 30,
        grants: []
      });
      const subscription = await ctx.repositories.subscriptions.create({
        subject,
        planId: plan.id,
        status: "active",
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        cancelAtPeriodEnd: false
      });

      const cancelScheduled = await ctx.repositories.subscriptions.update({
        id: subscription.id,
        cancelAtPeriodEnd: true,
        cancelledAt: new Date().toISOString()
      });
      assert.equal(cancelScheduled.cancelAtPeriodEnd, true);
      assert.ok(cancelScheduled.cancelledAt);

      await ctx.repositories.subscriptions.update({
        id: subscription.id,
        expiresAt: new Date(Date.now() - 1000).toISOString()
      });
      const expired = await ctx.repositories.subscriptions.listActiveExpired(new Date().toISOString(), 10);
      assert.equal(expired.length, 1);
      assert.equal(expired[0]?.id, subscription.id);

      const page = await ctx.repositories.subscriptions.listBySubject(subject, { limit: 1 });
      assert.equal(page.items.length, 1);
      assert.equal(page.items[0]?.cancelAtPeriodEnd, true);
    } finally {
      await ctx.close();
    }
  });
}

function user(id: string): SubjectReference {
  return { type: "user", id };
}
