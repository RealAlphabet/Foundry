import type { EntityId, ISODateString } from "./common.js";

export type FoundationEventType = string & {};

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
