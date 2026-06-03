import type { FoundryObservability } from "foundry-observability";
import { BusinessError } from "./errors.js";
import type { GrantService } from "./grant-service.js";
import type { BusinessEventPublisher } from "./outbox-services.js";
import type { BusinessRepositories } from "./repositories.js";
import type {
  BusinessId,
  CursorPagination,
  PaginatedResult,
  Purchase,
  PurchaseSettlement,
  Quote,
  SubjectReference
} from "./types.js";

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
