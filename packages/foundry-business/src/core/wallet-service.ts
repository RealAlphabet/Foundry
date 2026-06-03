import type { BusinessId, SubjectReference, Wallet } from "./types.js";
import type { BusinessRepositories } from "./repositories.js";
import type { BusinessEventPublisher } from "./outbox-services.js";

export class WalletService {
  constructor(private readonly repos: BusinessRepositories, private readonly events: BusinessEventPublisher) {}

  async create(owner: SubjectReference): Promise<Wallet> {
    const wallet = await this.repos.wallets.create(owner);
    await this.events.emit("wallet.created", { walletId: wallet.id, owner }, owner);
    return wallet;
  }

  list(owner: SubjectReference): Promise<Wallet[]> {
    return this.repos.wallets.listByOwner(owner);
  }

  balances(walletId: BusinessId) {
    return this.repos.ledger.listBalances(walletId);
  }

  balancesByOwner(owner: SubjectReference) {
    return this.repos.readModels.balancesByOwner(owner);
  }
}
