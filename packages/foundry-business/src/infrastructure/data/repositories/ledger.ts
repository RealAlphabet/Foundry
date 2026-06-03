import type { DataStore } from "foundry-data";
import { addMinorUnits } from "../../../core/amounts.js";
import type { LedgerRepository, WalletRepository } from "../../../core/repositories.js";
import type { Balance, LedgerEntry, LedgerTransaction, SubjectReference, Wallet } from "../../../core/types.js";
import {
  businessBalanceEntity,
  businessLedgerEntryEntity,
  businessLedgerTransactionEntity,
  businessWalletEntity
} from "../entities.js";
import {
  mapBalanceRecord,
  type BalanceRecord,
  mapLedgerEntryRecord,
  mapLedgerTransactionRecord,
  mapWalletRecord
} from "../mappers.js";
import { balanceId, now } from "../repository-utils.js";

export class DataWalletRepository implements WalletRepository {
  constructor(private readonly data: DataStore) {}

  async create(owner: SubjectReference): Promise<Wallet> {
    return this.data.repo(businessWalletEntity).create({
      owner,
      createdAt: now()
    });
  }

  async findById(id: string): Promise<Wallet | null> {
    return this.data.repo(businessWalletEntity).findById(id);
  }

  async listByOwner(owner: SubjectReference): Promise<Wallet[]> {
    return this.data.repo(businessWalletEntity).list({
      where: { owner },
      orderBy: [{ field: "createdAt", direction: "asc" }]
    });
  }
}

export class DataLedgerRepository implements LedgerRepository {
  constructor(private readonly data: DataStore) {}

  async transact(input: {
    transaction: Omit<LedgerTransaction, "id" | "createdAt">;
    entries: Array<Omit<LedgerEntry, "id" | "transactionId" | "createdAt">>;
    allowNegativeBalances?: boolean;
  }): Promise<{ transaction: LedgerTransaction; entries: LedgerEntry[] }> {
    if (input.transaction.idempotencyKey) {
      const existing = await this.findTransactionByIdempotencyKey(input.transaction.idempotencyKey);
      if (existing) return existing;
    }

    const transaction = await this.data.repo(businessLedgerTransactionEntity).create({
      reason: input.transaction.reason,
      idempotencyKey: input.transaction.idempotencyKey ?? null,
      referenceType: input.transaction.referenceType ?? null,
      referenceId: input.transaction.referenceId ?? null,
      createdAt: now()
    });

    const entries: LedgerEntry[] = [];
    for (const raw of input.entries) {
      const entry = await this.data.repo(businessLedgerEntryEntity).create({
        transactionId: transaction.id,
        walletId: raw.walletId,
        currencyId: raw.currencyId,
        amount: raw.amount,
        createdAt: now()
      });

      const current = await this.findBalance(raw.walletId, raw.currencyId);
      const next = addMinorUnits(current?.amount ?? "0", raw.amount);
      if (!input.allowNegativeBalances && BigInt(next) < 0n) {
        throw new Error("negative_balance_not_allowed");
      }
      if (current) {
        await this.data.repo(businessBalanceEntity).update(current.id, { amount: next });
      } else {
        await this.data.repo(businessBalanceEntity).create({
          id: balanceId(raw.walletId, raw.currencyId),
          walletId: raw.walletId,
          currencyId: raw.currencyId,
          amount: next
        });
      }
      entries.push(mapLedgerEntryRecord(entry));
    }

    return { transaction: mapLedgerTransactionRecord(transaction), entries };
  }

  async listTransactions(): Promise<LedgerTransaction[]> {
    const records = await this.data.repo(businessLedgerTransactionEntity).list({
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapLedgerTransactionRecord);
  }

  async listBalances(walletId: string): Promise<Balance[]> {
    const records = await this.data.repo(businessBalanceEntity).list({
      where: { walletId },
      orderBy: [{ field: "currencyId", direction: "asc" }]
    });
    return records.map(mapBalanceRecord);
  }

  async listBalancesByOwner(owner: SubjectReference): Promise<Balance[]> {
    const wallets = await new DataWalletRepository(this.data).listByOwner(owner);
    const balances = await Promise.all(wallets.map((wallet) => this.listBalances(wallet.id)));
    return balances.flat();
  }

  private async findBalance(walletId: string, currencyId: string): Promise<BalanceRecord | null> {
    const rows = await this.data.repo(businessBalanceEntity).list({
      where: { walletId, currencyId },
      limit: 1
    });
    return rows[0] ?? null;
  }

  private async findTransactionByIdempotencyKey(
    idempotencyKey: string
  ): Promise<{ transaction: LedgerTransaction; entries: LedgerEntry[] } | null> {
    const rows = await this.data.repo(businessLedgerTransactionEntity).list({
      where: { idempotencyKey },
      limit: 1
    });
    const transaction = rows[0];
    if (!transaction) return null;
    const entries = await this.data.repo(businessLedgerEntryEntity).list({
      where: { transactionId: transaction.id },
      orderBy: [{ field: "createdAt", direction: "asc" }]
    });
    return {
      transaction: mapLedgerTransactionRecord(transaction),
      entries: entries.map(mapLedgerEntryRecord)
    };
  }
}

