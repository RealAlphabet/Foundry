import type { DataStore, JsonValue } from "foundry-data";
import type {
  EventQuery,
  EventRepository,
  FoundationEvent,
  NewFoundationEvent,
  Page
} from "foundation-core";
import { authEventEntity } from "../../../entities.js";
import { mapEventRecord } from "../mappers.js";
import { normalizeLimit, now } from "../repository-utils.js";

export class DataEventRepository implements EventRepository {
  constructor(private readonly data: DataStore) {}

  async append<TPayload>(event: NewFoundationEvent<TPayload>): Promise<FoundationEvent<TPayload>> {
    const record = await this.data.repo(authEventEntity).create({
      actorId: event.actorId ?? null,
      type: event.type,
      payloadJson: event.payload as JsonValue,
      createdAt: now()
    });
    return mapEventRecord(record) as FoundationEvent<TPayload>;
  }

  async list(query: EventQuery = {}): Promise<Page<FoundationEvent>> {
    const limit = normalizeLimit(query.limit, 200, 50);
    const rows = await this.data.repo(authEventEntity).list({
      where: {
        ...(query.actorId ? { actorId: query.actorId } : {}),
        ...(query.type ? { type: query.type } : {}),
        ...(query.cursor ? { createdAt: { lt: query.cursor } } : {})
      },
      orderBy: [{ field: "createdAt", direction: "desc" }],
      limit
    });
    const items = rows.map(mapEventRecord);
    return {
      items,
      nextCursor: items.length === limit ? items[items.length - 1]?.createdAt : undefined
    };
  }
}

