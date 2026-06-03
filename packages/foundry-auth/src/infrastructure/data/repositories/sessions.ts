import type { DataStore } from "foundry-data";
import type { EntityId, NewSession, Session, SessionRepository } from "../../../core/index.js";
import { authSessionEntity } from "../../../entities.js";
import { mapSessionRecord } from "../mappers.js";
import { now } from "../repository-utils.js";

export class DataSessionRepository implements SessionRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: NewSession): Promise<Session> {
    const record = await this.data.repo(authSessionEntity).create({
      userId: input.userId,
      tokenHash: input.tokenHash,
      userAgent: input.context?.userAgent ?? null,
      ipAddress: input.context?.ipAddress ?? null,
      createdAt: now(),
      expiresAt: input.expiresAt,
      revokedAt: null
    });
    return mapSessionRecord(record);
  }

  async findById(id: EntityId): Promise<Session | null> {
    const record = await this.data.repo(authSessionEntity).findById(id);
    return record ? mapSessionRecord(record) : null;
  }

  async findByTokenHash(tokenHash: string): Promise<Session | null> {
    const rows = await this.data.repo(authSessionEntity).list({
      where: { tokenHash },
      limit: 1
    });
    return rows[0] ? mapSessionRecord(rows[0]) : null;
  }

  async listByUserId(userId: EntityId): Promise<Session[]> {
    const rows = await this.data.repo(authSessionEntity).list({
      where: { userId },
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return rows.map(mapSessionRecord);
  }

  async revoke(id: EntityId, revokedAt = now()): Promise<Session> {
    return mapSessionRecord(await this.data.repo(authSessionEntity).update(id, { revokedAt }));
  }
}

