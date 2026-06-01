import type { EntityId, ISODateString } from "./common.js";

export type FoundationEventType =
  | "user.created"
  | "user.updated"
  | "session.created"
  | "session.revoked"
  | "oauth.connected"
  | "oauth.disconnected"
  | "totp.enabled"
  | "totp.disabled"
  | (string & {});

export interface FoundationEvent<TPayload = unknown> {
  id: EntityId;
  actorId?: EntityId;
  type: FoundationEventType;
  payload: TPayload;
  createdAt: ISODateString;
}

export interface NewFoundationEvent<TPayload = unknown> {
  actorId?: EntityId;
  type: FoundationEventType;
  payload: TPayload;
}
