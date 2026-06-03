import type { FoundationEvent, Notification } from "../../core/types/index.js";

type EventRow = {
  id: string;
  actor_id: string | null;
  type: string;
  payload_json: string;
  created_at: string;
};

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

export function mapEvent(row: EventRow): FoundationEvent {
  return {
    id: row.id,
    actorId: row.actor_id ?? undefined,
    type: row.type,
    payload: JSON.parse(row.payload_json) as unknown,
    createdAt: row.created_at
  };
}

export function mapNotification(row: NotificationRow): Notification {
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
