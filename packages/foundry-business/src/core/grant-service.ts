import { BusinessError } from "./errors.js";
import { addDays, validateGrants } from "./business-validators.js";
import type { AmountPolicy, Grant, SubjectReference } from "./types.js";
import type { BusinessRepositories } from "./repositories.js";
import type { WalletResolutionContext, WalletResolver } from "./wallet-resolution.js";
import { WalletResolutionError } from "./wallet-resolution.js";
import type { LedgerService } from "./ledger-service.js";
import type { InventoryService } from "./inventory-service.js";
import type { EntitlementService } from "./entitlement-service.js";

export class GrantService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly ledger: LedgerService,
    private readonly inventory: InventoryService,
    private readonly entitlements: EntitlementService,
    private readonly amountPolicy: AmountPolicy,
    private readonly walletResolver: WalletResolver
  ) {}

  async apply(
    subject: SubjectReference,
    grants: Grant[],
    context: { referenceType: string; referenceId: string } & WalletResolutionContext
  ): Promise<void> {
    validateGrants(grants, this.amountPolicy);

    const ledgerEntries = [];
    for (const grant of grants.filter((grant): grant is Extract<Grant, { type: "currency" }> => grant.type === "currency")) {
      try {
        const resolved = await this.walletResolver.resolve({
          subject,
          grant,
          context,
          repositories: this.repos
        });
        ledgerEntries.push({
          walletId: resolved.walletId,
          currencyId: grant.currencyId,
          amount: grant.amount
        });
      } catch (error) {
        if (error instanceof WalletResolutionError) {
          throw new BusinessError(error.message, error.code);
        }
        throw error;
      }
    }

    if (ledgerEntries.length) {
      await this.ledger.transact({
        reason: "grant",
        referenceType: context.referenceType,
        referenceId: context.referenceId,
        entries: ledgerEntries,
        actor: subject
      });
    }

    for (const grant of grants) {
      if (grant.type === "inventory") {
        await this.inventory.grant(subject, grant.definitionId, grant.quantity ?? 1, grant.metadata ?? {});
      }
      if (grant.type === "entitlement") {
        const expiresAt = grant.expiresAt ?? (grant.durationDays ? addDays(new Date(), grant.durationDays).toISOString() : undefined);
        await this.entitlements.grant(subject, grant.key, expiresAt);
      }
    }
  }
}
