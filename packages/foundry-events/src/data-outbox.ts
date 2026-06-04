import {
  defineEntity,
  field,
  type DataStore,
  type EntityRecord
} from "foundry-data";
import type {
  NewOutboxMessage,
  OutboxDeadLetterMessage,
  OutboxDeadLetterRepository,
  OutboxMessage,
  OutboxRepository
} from "./index.js";

export const foundryOutboxEntity = defineEntity("foundry.outbox", {
  collection: "foundry_outbox",
  fields: {
    id: field.id(),
    type: field.text().indexed(),
    payloadJson: field.json<Record<string, any>>(),
    actor: field.subjectRef().nullable().indexed(),
    correlationId: field.text().nullable().indexed(),
    traceId: field.text().nullable().indexed(),
    metadataJson: field.json<Record<string, any>>().nullable(),
    createdAt: field.datetime().indexed(),
    dispatchedAt: field.datetime().nullable().indexed()
  },
  indexes: [["dispatchedAt", "createdAt"], ["type"], ["actor"], ["correlationId"], ["traceId"]]
});

export const foundryOutboxDeadLetterEntity = defineEntity("foundry.outbox.dead_letter", {
  collection: "foundry_outbox_dead_letters",
  fields: {
    id: field.id(),
    messageJson: field.json<Record<string, any>>(),
    error: field.text(),
    attempts: field.integer(),
    failedAt: field.datetime().indexed()
  },
  indexes: [["failedAt"]]
});

export const foundryOutboxDataEntities = [
  foundryOutboxEntity,
  foundryOutboxDeadLetterEntity
] as const;

export function createDataOutboxRepository(data: DataStore): OutboxRepository {
  return new DataOutboxRepository(data);
}

export function createDataOutboxDeadLetterRepository(data: DataStore): OutboxDeadLetterRepository {
  return new DataOutboxDeadLetterRepository(data);
}

export class DataOutboxRepository implements OutboxRepository {
  constructor(private readonly data: DataStore) {}

  async append(input: NewOutboxMessage): Promise<OutboxMessage> {
    const record = await this.data.repo(foundryOutboxEntity).create({
      type: input.type,
      payloadJson: normalizePayload(input.payload),
      actor: input.actor ?? null,
      correlationId: input.correlationId ?? null,
      traceId: input.traceId ?? null,
      metadataJson: input.metadata ?? null,
      createdAt: now(),
      dispatchedAt: null
    });
    return mapOutboxRecord(record);
  }

  async listPending(limit = 100): Promise<OutboxMessage[]> {
    const records = await this.data.repo(foundryOutboxEntity).list({
      where: { dispatchedAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "asc" }],
      limit
    });
    return records.map(mapOutboxRecord);
  }

  async markDispatched(id: string, dispatchedAt = now()): Promise<void> {
    await this.data.repo(foundryOutboxEntity).update(id, { dispatchedAt });
  }

  countPending(): Promise<number> {
    return this.data.repo(foundryOutboxEntity).count({ dispatchedAt: { isNull: true } });
  }
}

export class DataOutboxDeadLetterRepository implements OutboxDeadLetterRepository {
  constructor(private readonly data: DataStore) {}

  async append(input: OutboxDeadLetterMessage): Promise<void> {
    await this.data.repo(foundryOutboxDeadLetterEntity).create({
      messageJson: input.message as unknown as Record<string, unknown>,
      error: input.error,
      attempts: input.attempts,
      failedAt: input.failedAt
    });
  }

  count(): Promise<number> {
    return this.data.repo(foundryOutboxDeadLetterEntity).count();
  }
}

type OutboxRecord = EntityRecord<typeof foundryOutboxEntity>;

function mapOutboxRecord(record: OutboxRecord): OutboxMessage {
  return {
    id: record.id,
    type: record.type,
    payload: record.payloadJson,
    actor: record.actor ?? undefined,
    correlationId: record.correlationId ?? undefined,
    traceId: record.traceId ?? undefined,
    metadata: record.metadataJson ?? undefined,
    createdAt: record.createdAt,
    dispatchedAt: record.dispatchedAt ?? undefined
  };
}

function normalizePayload(payload: unknown): Record<string, unknown> {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    return payload as Record<string, unknown>;
  }
  return { value: payload };
}

function now(): string {
  return new Date().toISOString();
}
