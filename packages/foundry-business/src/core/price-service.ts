import { assertCurrencyDecimals, assertMinorUnitAmount } from "./amounts.js";
import type { AmountPolicy, Price } from "./types.js";
import type { BusinessRepositories } from "./repositories.js";
import type { BusinessEventPublisher } from "./outbox-services.js";

export class PriceService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly events: BusinessEventPublisher,
    private readonly amountPolicy: AmountPolicy
  ) {}

  async create(input: Omit<Price, "id" | "createdAt">): Promise<Price> {
    assertCurrencyDecimals(input.decimals);
    assertMinorUnitAmount(input.amount, this.amountPolicy);
    const price = await this.repos.prices.create(input);
    await this.events.emit("price.created", { priceId: price.id, key: price.key });
    return price;
  }

  list(): Promise<Price[]> {
    return this.repos.prices.list();
  }
}
