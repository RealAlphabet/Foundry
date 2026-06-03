import type { EntityId, ISODateString, SubjectReference } from "foundation-core";

export type NotificationChannel = "email" | "webhook" | "in_app" | (string & {});

export interface Notification {
  id: EntityId;
  recipient?: SubjectReference;
  channel: NotificationChannel;
  subject?: string;
  payload: unknown;
  createdAt: ISODateString;
  sentAt?: ISODateString;
}

