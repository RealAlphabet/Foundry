import { assertCurrencyDecimals, assertMinorUnitAmount } from "./amounts.js";
import type { BusinessRepositories } from "./repositories.js";
import type { AcquisitionOption, AmountPolicy, BusinessId, Product, SubjectReference } from "./types.js";

export interface ResolvedPrice {
  priceRef: string;
  priceId?: BusinessId;
  currencyCode: string;
  amount: string;
  decimals: number;
}

export interface PriceResolutionInput {
  subject: SubjectReference;
  product: Product;
  option: AcquisitionOption;
  priceRef: string;
  repositories: BusinessRepositories;
  amountPolicy: AmountPolicy;
}

export interface PriceResolver {
  resolve(input: PriceResolutionInput): Promise<ResolvedPrice>;
}

export class PriceResolutionError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

export class RepositoryPriceResolver implements PriceResolver {
  async resolve(input: PriceResolutionInput): Promise<ResolvedPrice> {
    const price = await input.repositories.prices.findByKey(input.priceRef);
    if (!price || !price.active) {
      throw new PriceResolutionError("Price reference is not available", "price_not_available");
    }
    assertCurrencyDecimals(price.decimals);
    assertMinorUnitAmount(price.amount, input.amountPolicy);
    return {
      priceRef: input.priceRef,
      priceId: price.id,
      currencyCode: price.currencyCode,
      amount: price.amount,
      decimals: price.decimals
    };
  }
}
