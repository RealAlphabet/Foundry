import type { DataStore } from "foundry-data";
import type { EntityId, TotpSecret, TotpSecretRepository } from "../../../core/index.js";
import { authTotpSecretEntity } from "../../../entities.js";
import { mapTotpSecretRecord, type TotpSecretRecord } from "../mappers.js";
import { now } from "../repository-utils.js";

export class DataTotpSecretRepository implements TotpSecretRepository {
  constructor(private readonly data: DataStore) {}

  async save(userId: EntityId, secretEncrypted: string): Promise<TotpSecret> {
    const existing = await this.findRecordByUserId(userId);
    const enabledAt = now();
    if (existing) {
      await this.data.repo(authTotpSecretEntity).update(existing.id, {
        secretEncrypted,
        enabledAt
      });
    } else {
      await this.data.repo(authTotpSecretEntity).create({
        userId,
        secretEncrypted,
        label: null,
        enabledAt,
        createdAt: enabledAt
      });
    }
    return this.findByUserId(userId) as Promise<TotpSecret>;
  }

  async findByUserId(userId: EntityId): Promise<TotpSecret | null> {
    const record = await this.findRecordByUserId(userId);
    return record ? mapTotpSecretRecord(record) : null;
  }

  async delete(userId: EntityId): Promise<void> {
    const record = await this.findRecordByUserId(userId);
    if (record) await this.data.repo(authTotpSecretEntity).delete(record.id);
  }

  private async findRecordByUserId(userId: EntityId): Promise<TotpSecretRecord | null> {
    const rows = await this.data.repo(authTotpSecretEntity).list({
      where: { userId },
      limit: 1
    });
    return rows[0] ?? null;
  }
}

