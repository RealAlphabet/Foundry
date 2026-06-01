import type { EntityId, ISODateString } from "./common.js";

export type NotificationChannel = "email" | "webhook" | "in_app" | (string & {});

export interface Notification {
  id: EntityId;
  userId?: EntityId;
  channel: NotificationChannel;
  subject?: string;
  payload: unknown;
  createdAt: ISODateString;
  sentAt?: ISODateString;
}
