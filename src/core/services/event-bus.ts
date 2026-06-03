import type { EventRepository } from "../repositories/index.js";
import type { EntityId, FoundationEvent, FoundationEventType } from "../types/index.js";
import type { EventBus as FoundryEventBus, EventEmitOptions } from "foundry-events";

export interface EventBus extends FoundryEventBus {
  emit<TPayload>(
    type: FoundationEventType,
    payload: TPayload,
    options?: EventEmitOptions & { actorId?: EntityId }
  ): Promise<FoundationEvent<TPayload>>;
}

export class PersistentEventBus implements EventBus {
  constructor(private readonly events: EventRepository) {}

  emit<TPayload>(
    type: FoundationEventType,
    payload: TPayload,
    options: EventEmitOptions & { actorId?: EntityId } = {}
  ): Promise<FoundationEvent<TPayload>> {
    return this.events.append({
      actorId: options.actorId ?? options.actor?.id,
      type,
      payload
    });
  }
}
