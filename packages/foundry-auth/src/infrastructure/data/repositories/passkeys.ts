import type { DataStore } from "foundry-data";
import type { EntityId, NewPasskey, Passkey, PasskeyRepository } from "../../../core/index.js";
import { authPasskeyEntity } from "../../../entities.js";
import { mapPasskeyRecord } from "../mappers.js";
import { now } from "../repository-utils.js";

export class DataPasskeyRepository implements PasskeyRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: NewPasskey): Promise<Passkey> {
    const record = await this.data.repo(authPasskeyEntity).create({
      userId: input.userId,
      credentialId: input.credentialId,
      publicKey: input.publicKey,
      counter: input.counter ?? 0,
      name: input.name,
      transports: input.transports ?? [],
      createdAt: now(),
      lastUsedAt: null,
      disabledAt: null
    });
    return mapPasskeyRecord(record);
  }

  async listByUserId(userId: EntityId): Promise<Passkey[]> {
    const rows = await this.data.repo(authPasskeyEntity).list({
      where: { userId, disabledAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return rows.map(mapPasskeyRecord);
  }

  async findByCredentialId(credentialId: string): Promise<Passkey | null> {
    const rows = await this.data.repo(authPasskeyEntity).list({
      where: { credentialId, disabledAt: { isNull: true } },
      limit: 1
    });
    return rows[0] ? mapPasskeyRecord(rows[0]) : null;
  }

  async delete(userId: EntityId, id: EntityId): Promise<void> {
    const record = await this.data.repo(authPasskeyEntity).findById(id);
    if (record?.userId === userId) {
      await this.data.repo(authPasskeyEntity).update(id, { disabledAt: now() });
    }
  }

  countByUserId(userId: EntityId): Promise<number> {
    return this.data.repo(authPasskeyEntity).count({ userId, disabledAt: { isNull: true } });
  }

  async updateCounter(id: EntityId, counter: number, lastUsedAt = now()): Promise<Passkey> {
    const record = await this.data.repo(authPasskeyEntity).update(id, { counter, lastUsedAt });
    return mapPasskeyRecord(record);
  }
}

