import type { EntityId, Notification, NotificationChannel } from "../types/index.js";

export interface NewNotification {
  userId?: EntityId;
  channel: NotificationChannel;
  subject?: string;
  payload: unknown;
}

export interface NotificationRepository {
  create(input: NewNotification): Promise<Notification>;
  markSent(id: EntityId, sentAt?: string): Promise<Notification>;
}
