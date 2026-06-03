import type { DataStore } from "foundry-data";
import { NotFoundError } from "foundation-core";
import type { EntityId, PasswordCredential, PasswordCredentialRepository } from "../../../core/index.js";
import { authPasswordCredentialEntity } from "../../../entities.js";
import { mapPasswordCredential, type PasswordCredentialRecord } from "../mappers.js";
import { now } from "../repository-utils.js";

export class DataPasswordCredentialRepository implements PasswordCredentialRepository {
  constructor(private readonly data: DataStore) {}

  async create(userId: EntityId, passwordHash: string): Promise<PasswordCredential> {
    const timestamp = now();
    await this.data.repo(authPasswordCredentialEntity).create({
      userId,
      passwordHash,
      createdAt: timestamp,
      updatedAt: timestamp
    });
    return this.findByUserIdOrThrow(userId);
  }

  async findByUserId(userId: EntityId): Promise<PasswordCredential | null> {
    const rows = await this.data.repo(authPasswordCredentialEntity).list({
      where: { userId },
      limit: 1
    });
    return rows[0] ? mapPasswordCredential(rows[0]) : null;
  }

  async updateHash(userId: EntityId, passwordHash: string): Promise<PasswordCredential> {
    const current = await this.findRecordByUserIdOrThrow(userId);
    await this.data.repo(authPasswordCredentialEntity).update(current.id, {
      passwordHash,
      updatedAt: now()
    });
    return this.findByUserIdOrThrow(userId);
  }

  private async findByUserIdOrThrow(userId: EntityId): Promise<PasswordCredential> {
    const credential = await this.findByUserId(userId);
    if (!credential) throw new NotFoundError("Password credential not found");
    return credential;
  }

  private async findRecordByUserIdOrThrow(userId: EntityId): Promise<PasswordCredentialRecord> {
    const rows = await this.data.repo(authPasswordCredentialEntity).list({
      where: { userId },
      limit: 1
    });
    const record = rows[0];
    if (!record) throw new NotFoundError("Password credential not found");
    return record;
  }
}

