import type { DataStore } from "foundry-data";
import type { BusinessOutboxRepository, IdempotencyRepository } from "../../../core/repositories.js";
import type { BusinessOutboxEvent, IdempotencyRecord } from "../../../core/types.js";
import { businessIdempotencyEntity, businessOutboxEntity } from "../entities.js";
import { mapIdempotencyRecord, mapOutboxRecord } from "../mappers.js";
import { idempotencyId, normalizeBusinessLimit, now } from "../repository-utils.js";

export class DataIdempotencyRepository implements IdempotencyRepository {
  constructor(private readonly data: DataStore) {}

  async find(scope: string, key: string): Promise<IdempotencyRecord | null> {
    const rows = await this.data.repo(businessIdempotencyEntity).list({
      where: { scope, key },
      limit: 1
    });
    return rows[0] ? mapIdempotencyRecord(rows[0]) : null;
  }

  async create(input: Pick<IdempotencyRecord, "scope" | "key" | "status">): Promise<IdempotencyRecord> {
    const record = await this.data.repo(businessIdempotencyEntity).create({
      id: idempotencyId(input.scope, input.key),
      scope: input.scope,
      key: input.key,
      status: input.status,
      responseJson: null,
      createdAt: now(),
      completedAt: null
    });
    return mapIdempotencyRecord(record);
  }

  async complete(scope: string, key: string, responseJson: string): Promise<IdempotencyRecord> {
    const existing = await this.find(scope, key);
    if (!existing) throw new Error("idempotency_not_found");
    const record = await this.data.repo(businessIdempotencyEntity).update(idempotencyId(scope, key), {
      status: "completed",
      responseJson,
      completedAt: now()
    });
    return mapIdempotencyRecord(record);
  }
}

export class DataBusinessOutboxRepository implements BusinessOutboxRepository {
  constructor(private readonly data: DataStore) {}

  async append(input: Omit<BusinessOutboxEvent, "id" | "createdAt" | "dispatchedAt">): Promise<BusinessOutboxEvent> {
    const record = await this.data.repo(businessOutboxEntity).create({
      type: input.type,
      payloadJson: input.payload,
      actor: input.actor ?? null,
      createdAt: now(),
      dispatchedAt: null
    });
    return mapOutboxRecord(record);
  }

  async listPending(limit = 100): Promise<BusinessOutboxEvent[]> {
    const records = await this.data.repo(businessOutboxEntity).list({
      where: { dispatchedAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "asc" }],
      limit: normalizeBusinessLimit(limit)
    });
    return records.map(mapOutboxRecord);
  }

  async markDispatched(id: string, dispatchedAt = now()): Promise<void> {
    await this.data.repo(businessOutboxEntity).update(id, { dispatchedAt });
  }

  async countPending(): Promise<number> {
    return this.data.repo(businessOutboxEntity).count({ dispatchedAt: { isNull: true } });
  }
}

