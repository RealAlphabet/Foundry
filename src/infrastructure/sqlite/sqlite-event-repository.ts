import { randomUUID } from "node:crypto";
import type { Database as SQLiteDatabase } from "better-sqlite3";
import type { EventQuery, EventRepository } from "../../core/repositories/index.js";
import type { FoundationEvent, NewFoundationEvent, Page } from "../../core/types/index.js";
import { mapEvent } from "./mappers.js";

export class SQLiteEventRepository implements EventRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async append<TPayload>(event: NewFoundationEvent<TPayload>): Promise<FoundationEvent<TPayload>> {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO events (id, actor_id, type, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, event.actorId ?? null, event.type, JSON.stringify(event.payload), createdAt);

    return {
      id,
      actorId: event.actorId,
      type: event.type,
      payload: event.payload,
      createdAt
    };
  }

  async list(query: EventQuery = {}): Promise<Page<FoundationEvent>> {
    const limit = Math.min(query.limit ?? 50, 200);
    const filters: string[] = [];
    const params: Record<string, string | number> = { limit };

    if (query.actorId) {
      filters.push("actor_id = @actorId");
      params.actorId = query.actorId;
    }

    if (query.type) {
      filters.push("type = @type");
      params.type = query.type;
    }

    if (query.cursor) {
      filters.push("created_at < @cursor");
      params.cursor = query.cursor;
    }

    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const rows = this.db
      .prepare(`SELECT * FROM events ${where} ORDER BY created_at DESC LIMIT @limit`)
      .all(params);
    const items = rows.map((row) => mapEvent(row as Parameters<typeof mapEvent>[0]));

    return {
      items,
      nextCursor: items.length === limit ? items[items.length - 1]?.createdAt : undefined
    };
  }
}
