import type { BusinessRepositories } from "./repositories.js";
import type { BusinessId, Grant, SubjectReference } from "./types.js";

export type CurrencyGrant = Extract<Grant, { type: "currency" }>;

export interface WalletResolutionContext {
  walletsByCurrencyId?: Record<BusinessId, BusinessId>;
}

export interface WalletResolverInput {
  subject: SubjectReference;
  grant: CurrencyGrant;
  context: WalletResolutionContext;
  repositories: BusinessRepositories;
}

export interface WalletResolver {
  resolve(input: WalletResolverInput): Promise<{ walletId: BusinessId }>;
}

export class WalletResolutionError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

export class StrictWalletResolver implements WalletResolver {
  async resolve(input: WalletResolverInput): Promise<{ walletId: BusinessId }> {
    const walletId = input.grant.walletId ?? input.context.walletsByCurrencyId?.[input.grant.currencyId];
    if (!walletId) {
      throw new WalletResolutionError("Wallet resolution is required for currency grants", "wallet_resolution_required");
    }

    const wallet = await input.repositories.wallets.findById(walletId);
    if (!wallet) {
      throw new WalletResolutionError("Resolved wallet does not exist", "wallet_not_found");
    }
    if (wallet.owner.type !== input.subject.type || wallet.owner.id !== input.subject.id) {
      throw new WalletResolutionError("Resolved wallet does not belong to the subject", "wallet_owner_mismatch");
    }

    return { walletId };
  }
}
