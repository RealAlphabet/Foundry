import type { EntityId, SubjectReference } from "foundation-core";
import type { Notification, NotificationChannel } from "./types.js";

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

