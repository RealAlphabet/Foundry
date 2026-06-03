import type { FoundryObservability } from "foundry-observability";
import { BusinessError } from "./errors.js";
import {
  validateAcquisitionOption,
  validateAcquisitionOptions,
  validateGrants
} from "./business-validators.js";
import { assertBusinessPolicies } from "./policy-enforcement.js";
import {
  PriceResolutionError,
  type PriceResolver,
  type ResolvedPrice
} from "./price-resolution.js";
import type { BusinessPolicyRegistry } from "./policies.js";
import type { LedgerService } from "./ledger-service.js";
import type { GrantService } from "./grant-service.js";
import type { BusinessEventPublisher } from "./outbox-services.js";
import type { BusinessRepositories } from "./repositories.js";
import type {
  AcquisitionRequirement,
  AmountPolicy,
  BusinessId,
  Product,
  ProductPurchaseResult,
  SubjectReference
} from "./types.js";
import {
  WalletResolutionError,
  type WalletResolutionContext,
  type WalletResolver
} from "./wallet-resolution.js";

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
