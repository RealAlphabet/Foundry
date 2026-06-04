import {
  createOutboxDispatcher,
  type EventBus,
  type OutboxDispatcher,
  type OutboxRepository
} from "foundry-events";
import type { BusinessId, BusinessOutboxEvent, SubjectReference } from "./types.js";
import type { BusinessRepositories } from "./repositories.js";

export class BusinessEventPublisher {
  constructor(private readonly outbox: OutboxRepository<BusinessOutboxEvent>) {}

  async emit<TPayload extends Record<string, unknown>>(type: string, payload: TPayload, actor?: SubjectReference): Promise<void> {
    await this.outbox.append({ type, payload, actor });
  }
}

export class BusinessOutboxService implements OutboxDispatcher {
  private readonly dispatcher: OutboxDispatcher;

  constructor(private readonly repos: BusinessRepositories, eventBus: EventBus) {
    this.dispatcher = createOutboxDispatcher(repos.outbox, eventBus, {
      map: (event) => ({
        type: event.type,
        payload: event.payload,
        options: { actor: event.actor, actorId: event.actor?.id }
      })
    });
  }

  listPending(limit?: number): Promise<BusinessOutboxEvent[]> {
    return this.repos.outbox.listPending(limit);
  }

  async dispatchPending(limit?: number): Promise<number> {
    return this.dispatcher.dispatchPending(limit);
  }
}

export class BusinessReadModelService {
  constructor(private readonly repos: BusinessRepositories) {}

  balancesByOwner(owner: SubjectReference) {
    return this.repos.readModels.balancesByOwner(owner);
  }

  activeEntitlements(subject: SubjectReference) {
    return this.repos.readModels.activeEntitlements(subject);
  }

  activeSubscriptions(subject: SubjectReference) {
    return this.repos.readModels.activeSubscriptions(subject);
  }

  couponStats(couponId: BusinessId) {
    return this.repos.readModels.couponStats(couponId);
  }
}
