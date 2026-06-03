import { randomUUID } from "node:crypto";
import type { Database as SQLiteDatabase } from "better-sqlite3";
import type {
  NewNotification,
  NotificationRepository
} from "../../core/repositories/index.js";
import { NotFoundError } from "../../core/services/index.js";
import type { EntityId, Notification } from "../../core/types/index.js";
import { mapNotification } from "./mappers.js";

export class SQLiteNotificationRepository implements NotificationRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async create(input: NewNotification): Promise<Notification> {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO notifications (id, recipient_type, recipient_id, channel, subject, payload_json, created_at, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
    `).run(
      id,
      input.recipient?.type ?? null,
      input.recipient?.id ?? null,
      input.channel,
      input.subject ?? null,
      JSON.stringify(input.payload),
      createdAt
    );
    return this.findByIdOrThrow(id);
  }

  async markSent(id: EntityId, sentAt = new Date().toISOString()): Promise<Notification> {
    this.db.prepare("UPDATE notifications SET sent_at = ? WHERE id = ?").run(sentAt, id);
    return this.findByIdOrThrow(id);
  }

  private async findByIdOrThrow(id: EntityId): Promise<Notification> {
    const row = this.db.prepare("SELECT * FROM notifications WHERE id = ?").get(id);
    if (!row) {
      throw new NotFoundError("Notification not found");
    }
    return mapNotification(row as Parameters<typeof mapNotification>[0]);
  }
}
