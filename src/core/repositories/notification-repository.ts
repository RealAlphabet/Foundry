import type { EntityId, Notification, NotificationChannel, SubjectReference } from "../types/index.js";

export interface NewNotification {
  recipient?: SubjectReference;
  channel: NotificationChannel;
  subject?: string;
  payload: unknown;
}

export interface NotificationRepository {
  create(input: NewNotification): Promise<Notification>;
  markSent(id: EntityId, sentAt?: string): Promise<Notification>;
}
