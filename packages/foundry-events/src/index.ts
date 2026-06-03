export interface EventActor {
  type: string;
  id: string;
}

export interface EventEnvelope<TPayload = unknown> {
  id: string;
  type: string;
  payload: TPayload;
  actor?: EventActor;
  occurredAt: string;
  metadata?: Record<string, unknown>;
}

export interface EventEmitOptions {
  actor?: EventActor;
  actorId?: string;
  metadata?: Record<string, unknown>;
}

export interface EventBus {
  emit<TPayload>(type: string, payload: TPayload, options?: EventEmitOptions): Promise<unknown>;
}

export interface OutboxMessage<TPayload = Record<string, unknown>> {
  id: string;
  type: string;
  payload: TPayload;
  actor?: EventActor;
  createdAt: string;
  dispatchedAt?: string;
}

export type NewOutboxMessage<TMessage extends OutboxMessage = OutboxMessage> = Omit<
  TMessage,
  "id" | "createdAt" | "dispatchedAt"
>;

export interface OutboxRepository<TMessage extends OutboxMessage = OutboxMessage> {
  append(input: NewOutboxMessage<TMessage>): Promise<TMessage>;
  listPending(limit?: number): Promise<TMessage[]>;
  markDispatched(id: string, dispatchedAt?: string): Promise<void>;
  countPending?(): Promise<number>;
}

export interface OutboxDispatcher {
  dispatchPending(limit?: number): Promise<number>;
}

export interface OutboxDispatchOptions<TMessage extends OutboxMessage = OutboxMessage> {
  map?(message: TMessage): { type: string; payload: unknown; options?: EventEmitOptions };
  now?(): Date;
}

export function createOutboxDispatcher<TMessage extends OutboxMessage>(
  repository: OutboxRepository<TMessage>,
  eventBus: EventBus,
  options: OutboxDispatchOptions<TMessage> = {}
): OutboxDispatcher {
  return {
    async dispatchPending(limit?: number): Promise<number> {
      const messages = await repository.listPending(limit);
      for (const message of messages) {
        const mapped = options.map?.(message) ?? {
          type: message.type,
          payload: message.payload,
          options: { actor: message.actor }
        };
        await eventBus.emit(mapped.type, mapped.payload, mapped.options);
        await repository.markDispatched(message.id, (options.now?.() ?? new Date()).toISOString());
      }
      return messages.length;
    }
  };
}
