import { randomUUID } from "node:crypto";
import type { Database as SQLiteDatabase } from "better-sqlite3";
import { NotFoundError, type EntityId } from "foundation-core";
import type { NewNotification, NotificationRepository } from "./repository.js";
import type { Notification } from "./types.js";

type NotificationRow = {
  id: string;
  recipient_type: string | null;
  recipient_id: string | null;
  channel: string;
  subject: string | null;
  payload_json: string;
  created_at: string;
  sent_at: string | null;
};

export class SQLiteNotificationRepository implements NotificationRepository {
  constructor(private readonly db: SQLiteDatabase) {
    this.migrate();
  }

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

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        recipient_type TEXT,
        recipient_id TEXT,
        channel TEXT NOT NULL,
        subject TEXT,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        sent_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_type, recipient_id);
    `);
  }

  private async findByIdOrThrow(id: EntityId): Promise<Notification> {
    const row = this.db.prepare("SELECT * FROM notifications WHERE id = ?").get(id);
    if (!row) {
      throw new NotFoundError("Notification not found");
    }
    return mapNotification(row as NotificationRow);
  }
}

function mapNotification(row: NotificationRow): Notification {
  return {
    id: row.id,
    recipient: row.recipient_type && row.recipient_id ? { type: row.recipient_type, id: row.recipient_id } : undefined,
    channel: row.channel,
    subject: row.subject ?? undefined,
    payload: JSON.parse(row.payload_json) as unknown,
    createdAt: row.created_at,
    sentAt: row.sent_at ?? undefined
  };
}

