import type { FoundryObservability } from "foundry-observability";
import { assertMinorUnitAmount } from "./amounts.js";
import { BusinessError } from "./errors.js";
import type { AmountPolicy, BusinessId, SubjectReference } from "./types.js";
import type { BusinessRepositories } from "./repositories.js";
import type { BusinessEventPublisher } from "./outbox-services.js";

export class LedgerService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly events: BusinessEventPublisher,
    private readonly amountPolicy: AmountPolicy,
    private readonly observability: FoundryObservability
  ) {}

  async transact(input: {
    reason: string;
    idempotencyKey?: string;
    referenceType?: string;
    referenceId?: string;
    entries: Array<{ walletId: BusinessId; currencyId: BusinessId; amount: string }>;
    actor?: SubjectReference;
    allowNegativeBalances?: boolean;
  }) {
    return this.repos.transactions.run(async (tx) => {
      if (input.entries.length === 0) {
        throw new BusinessError("Ledger transaction requires at least one entry", "ledger_empty");
      }
      for (const entry of input.entries) {
        assertMinorUnitAmount(entry.amount, this.amountPolicy);
      }

      const span = this.observability.tracer.startSpan("business.ledger.transact", {
        entries: input.entries.length,
        reason: input.reason
      });
      try {
        const result = await tx.ledger.transact({
          transaction: {
            reason: input.reason,
            idempotencyKey: input.idempotencyKey,
            referenceType: input.referenceType,
            referenceId: input.referenceId
          },
          entries: input.entries,
          allowNegativeBalances: input.allowNegativeBalances
        });
        this.observability.metrics.increment("foundry.business.ledger.transactions", 1, { reason: input.reason });
        await this.events.emit(
          "ledger.transaction.created",
          { transactionId: result.transaction.id, entries: result.entries },
          input.actor
        );
        span.end();
        return result;
      } catch (error) {
        span.end(error);
        if (error instanceof Error && error.message === "negative_balance_not_allowed") {
          throw new BusinessError("Negative balance is not allowed", "negative_balance_not_allowed");
        }
        throw error;
      }
    });
  }
}
