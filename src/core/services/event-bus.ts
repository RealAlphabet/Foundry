import type { EventRepository } from "../repositories/index.js";
import type { EntityId, FoundationEvent, FoundationEventType } from "../types/index.js";

export interface EventBus {
  emit<TPayload>(
    type: FoundationEventType,
    payload: TPayload,
    options?: { actorId?: EntityId }
  ): Promise<FoundationEvent<TPayload>>;
}

export class PersistentEventBus implements EventBus {
  constructor(private readonly events: EventRepository) {}

  emit<TPayload>(
    type: FoundationEventType,
    payload: TPayload,
    options: { actorId?: EntityId } = {}
  ): Promise<FoundationEvent<TPayload>> {
    return this.events.append({
      actorId: options.actorId,
      type,
      payload
    });
  }
}
