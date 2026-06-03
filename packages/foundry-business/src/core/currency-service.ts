import { assertCurrencyDecimals } from "./amounts.js";
import type { AmountPolicy, Currency } from "./types.js";
import type { BusinessRepositories } from "./repositories.js";
import type { BusinessEventPublisher } from "./outbox-services.js";

export class CurrencyService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly events: BusinessEventPublisher,
    private readonly amountPolicy: AmountPolicy
  ) {}

  async create(input: { code: string; displayName: string; decimals: number; transferable?: boolean }): Promise<Currency> {
    assertCurrencyDecimals(input.decimals);
    const currency = await this.repos.currencies.create({
      code: input.code,
      displayName: input.displayName,
      decimals: input.decimals,
      transferable: input.transferable ?? true
    });
    await this.events.emit("currency.created", { currencyId: currency.id, code: currency.code });
    return currency;
  }

  list(): Promise<Currency[]> {
    return this.repos.currencies.list();
  }
}
