import type { DataStore } from "foundry-data";
import { NotFoundError } from "foundation-core";
import type {
  BackupCode,
  BackupCodeMetadata,
  BackupCodeRepository,
  EntityId,
  NewBackupCode
} from "../../../core/index.js";
import { authBackupCodeEntity } from "../../../entities.js";
import { mapBackupCodeRecord } from "../mappers.js";
import { now } from "../repository-utils.js";

export class DataBackupCodeRepository implements BackupCodeRepository {
  constructor(private readonly data: DataStore) {}

  async replaceForUser(userId: EntityId, codes: NewBackupCode[]): Promise<BackupCode[]> {
    const createdAt = now();
    await this.revokeAllForUser(userId, createdAt);
    const created: BackupCode[] = [];
    for (const code of codes) {
      const record = await this.data.repo(authBackupCodeEntity).create({
        ...(code.id ? { id: code.id } : {}),
        userId,
        codeHash: code.codeHash,
        createdAt,
        usedAt: null,
        revokedAt: null
      });
      created.push(mapBackupCodeRecord(record));
    }
    return created;
  }

  async findActiveByHash(codeHash: string): Promise<BackupCode | null> {
    const rows = await this.data.repo(authBackupCodeEntity).list({
      where: { codeHash, usedAt: { isNull: true }, revokedAt: { isNull: true } },
      limit: 1
    });
    return rows[0] ? mapBackupCodeRecord(rows[0]) : null;
  }

  async consume(id: EntityId, usedAt = now()): Promise<BackupCode> {
    const record = await this.data.repo(authBackupCodeEntity).findById(id);
    if (!record || record.usedAt || record.revokedAt) {
      throw new NotFoundError("Backup code not found");
    }
    return mapBackupCodeRecord(await this.data.repo(authBackupCodeEntity).update(id, { usedAt }));
  }

  countActiveByUserId(userId: EntityId): Promise<number> {
    return this.data.repo(authBackupCodeEntity).count({
      userId,
      usedAt: { isNull: true },
      revokedAt: { isNull: true }
    });
  }

  async revokeAllForUser(userId: EntityId, revokedAt = now()): Promise<void> {
    const records = await this.data.repo(authBackupCodeEntity).list({
      where: { userId, revokedAt: { isNull: true } },
      limit: 500
    });
    for (const record of records) {
      await this.data.repo(authBackupCodeEntity).update(record.id, { revokedAt });
    }
  }

  async getMetadata(userId: EntityId): Promise<BackupCodeMetadata> {
    const all = await this.data.repo(authBackupCodeEntity).list({
      where: { userId },
      orderBy: [{ field: "createdAt", direction: "desc" }],
      limit: 500
    });
    const used = all
      .filter((code) => code.usedAt)
      .sort((left, right) => (right.usedAt ?? "").localeCompare(left.usedAt ?? ""))[0];
    return {
      remaining: await this.countActiveByUserId(userId),
      createdAt: all[0]?.createdAt,
      lastUsedAt: used?.usedAt ?? undefined
    };
  }
}

