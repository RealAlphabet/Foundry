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

export interface OutboxDeadLetterMessage<TMessage extends OutboxMessage = OutboxMessage> {
  message: TMessage;
  error: string;
  attempts: number;
  failedAt: string;
}

export interface OutboxDeadLetterRepository<TMessage extends OutboxMessage = OutboxMessage> {
  append(input: OutboxDeadLetterMessage<TMessage>): Promise<void>;
  count?(): Promise<number>;
}

export interface OutboxDispatchResult {
  scanned: number;
  dispatched: number;
  failed: number;
  deadLettered: number;
}

export interface OutboxDiagnosticsSnapshot {
  pending?: number;
  dispatched: number;
  failed: number;
  deadLettered: number;
  deadLetter?: number;
}

export interface OutboxDispatcher {
  dispatchPending(limit?: number): Promise<number>;
  dispatchPendingDetailed?(limit?: number): Promise<OutboxDispatchResult>;
  diagnostics?(): Promise<OutboxDiagnosticsSnapshot>;
}

export interface OutboxDispatchOptions<TMessage extends OutboxMessage = OutboxMessage> {
  map?(message: TMessage): { type: string; payload: unknown; options?: EventEmitOptions };
  now?(): Date;
  retry?: {
    maxAttempts?: number;
    backoffMs?: number;
  };
  deadLetter?: OutboxDeadLetterRepository<TMessage>;
}

export function createOutboxDispatcher<TMessage extends OutboxMessage>(
  repository: OutboxRepository<TMessage>,
  eventBus: EventBus,
  options: OutboxDispatchOptions<TMessage> = {}
): OutboxDispatcher {
  const attempts = new Map<string, number>();
  const nextAttemptAt = new Map<string, number>();
  const stats = {
    dispatched: 0,
    failed: 0,
    deadLettered: 0
  };
  const maxAttempts = normalizePositiveInteger(options.retry?.maxAttempts, 3);
  const backoffMs = normalizeNonNegativeInteger(options.retry?.backoffMs, 1000);

  async function dispatchPendingDetailed(limit?: number): Promise<OutboxDispatchResult> {
    const messages = await repository.listPending(limit);
    const now = options.now?.() ?? new Date();
    const nowMs = now.getTime();
    const result: OutboxDispatchResult = {
      scanned: messages.length,
      dispatched: 0,
      failed: 0,
      deadLettered: 0
    };

    for (const message of messages) {
      if ((nextAttemptAt.get(message.id) ?? 0) > nowMs) {
        continue;
      }

      try {
        const mapped = options.map?.(message) ?? {
          type: message.type,
          payload: message.payload,
          options: { actor: message.actor }
        };
        await eventBus.emit(mapped.type, mapped.payload, mapped.options);
        await repository.markDispatched(message.id, (options.now?.() ?? new Date()).toISOString());
        attempts.delete(message.id);
        nextAttemptAt.delete(message.id);
        result.dispatched++;
        stats.dispatched++;
      } catch (error) {
        const nextAttempts = (attempts.get(message.id) ?? 0) + 1;
        attempts.set(message.id, nextAttempts);
        result.failed++;
        stats.failed++;

        if (nextAttempts >= maxAttempts && options.deadLetter) {
          await options.deadLetter.append({
            message,
            error: error instanceof Error ? error.message : String(error),
            attempts: nextAttempts,
            failedAt: (options.now?.() ?? new Date()).toISOString()
          });
          await repository.markDispatched(message.id, (options.now?.() ?? new Date()).toISOString());
          attempts.delete(message.id);
          nextAttemptAt.delete(message.id);
          result.deadLettered++;
          stats.deadLettered++;
          continue;
        }

        nextAttemptAt.set(message.id, nowMs + backoffMs * nextAttempts);
      }
    }

    return result;
  }

  return {
    async dispatchPending(limit?: number): Promise<number> {
      return (await dispatchPendingDetailed(limit)).dispatched;
    },
    dispatchPendingDetailed,
    async diagnostics(): Promise<OutboxDiagnosticsSnapshot> {
      return {
        pending: await repository.countPending?.(),
        dispatched: stats.dispatched,
        failed: stats.failed,
        deadLettered: stats.deadLettered,
        deadLetter: await options.deadLetter?.count?.()
      };
    }
  };
}

function normalizePositiveInteger(value: number | undefined, fallback: number): number {
  return Number.isSafeInteger(value) && value !== undefined && value > 0 ? value : fallback;
}

function normalizeNonNegativeInteger(value: number | undefined, fallback: number): number {
  return Number.isSafeInteger(value) && value !== undefined && value >= 0 ? value : fallback;
}
