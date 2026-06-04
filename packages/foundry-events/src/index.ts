export * from "./data-outbox.js";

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
  correlationId?: string;
  traceId?: string;
  metadata?: Record<string, unknown>;
}

export interface EventEmitOptions {
  actor?: EventActor;
  actorId?: string;
  correlationId?: string;
  traceId?: string;
  metadata?: Record<string, unknown>;
}

export interface EventBus {
  emit<TPayload>(type: string, payload: TPayload, options?: EventEmitOptions): Promise<unknown>;
}

export interface OutboxPublisher extends EventBus {}

export interface OutboxMessage<TPayload = Record<string, unknown>> {
  id: string;
  type: string;
  payload: TPayload;
  actor?: EventActor;
  correlationId?: string;
  traceId?: string;
  metadata?: Record<string, unknown>;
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

export function createOutboxPublisher(repository: OutboxRepository): OutboxPublisher {
  return {
    emit<TPayload>(type: string, payload: TPayload, options: EventEmitOptions = {}): Promise<unknown> {
      return repository.append({
        type,
        payload: normalizeOutboxPayload(payload),
        actor: options.actor ?? (options.actorId ? { type: "user", id: options.actorId } : undefined),
        correlationId: options.correlationId,
        traceId: options.traceId,
        metadata: options.metadata
      });
    }
  };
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

export class MemoryOutboxDeadLetterRepository<TMessage extends OutboxMessage = OutboxMessage>
  implements OutboxDeadLetterRepository<TMessage>
{
  private readonly messages: OutboxDeadLetterMessage<TMessage>[] = [];

  async append(input: OutboxDeadLetterMessage<TMessage>): Promise<void> {
    this.messages.push(input);
  }

  async count(): Promise<number> {
    return this.messages.length;
  }

  list(): OutboxDeadLetterMessage<TMessage>[] {
    return [...this.messages];
  }

  clear(): void {
    this.messages.length = 0;
  }
}

export interface OutboxDispatchResult {
  scanned: number;
  dispatched: number;
  failed: number;
  skippedByBackoff: number;
  deadLettered: number;
}

export interface OutboxDiagnosticsSnapshot {
  pending?: number;
  dispatched: number;
  failed: number;
  skippedByBackoff: number;
  deadLettered: number;
  deadLetter?: number;
}

export interface OutboxDispatcher {
  dispatchPending(limit?: number): Promise<number>;
  dispatchPendingDetailed?(limit?: number): Promise<OutboxDispatchResult>;
  diagnostics?(): Promise<OutboxDiagnosticsSnapshot>;
}

export type OutboxBackoffStrategy = "linear" | "exponential";

export interface OutboxLoggerPort {
  warn(event: { message: string; module?: string; action?: string; attributes?: Record<string, unknown>; error?: unknown }): void;
  error(event: { message: string; module?: string; action?: string; attributes?: Record<string, unknown>; error?: unknown }): void;
}

export interface OutboxMetricsPort {
  increment(name: string, value?: number, tags?: Record<string, string | number | boolean | undefined>): void;
  observe(name: string, value: number, tags?: Record<string, string | number | boolean | undefined>): void;
}

export interface OutboxSpanPort {
  setAttribute(name: string, value: string | number | boolean | undefined): void;
  end(error?: unknown): void;
}

export interface OutboxTracerPort {
  startSpan(name: string, attributes?: Record<string, string | number | boolean | undefined>): OutboxSpanPort;
}

export interface OutboxDispatchOptions<TMessage extends OutboxMessage = OutboxMessage> {
  map?(message: TMessage): { type: string; payload: unknown; options?: EventEmitOptions };
  now?(): Date;
  retry?: {
    maxAttempts?: number;
    backoffMs?: number;
    maxBackoffMs?: number;
    strategy?: OutboxBackoffStrategy;
  };
  deadLetter?: OutboxDeadLetterRepository<TMessage>;
  observability?: {
    logger?: OutboxLoggerPort;
    metrics?: OutboxMetricsPort;
    tracer?: OutboxTracerPort;
  };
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
    skippedByBackoff: 0,
    deadLettered: 0
  };
  const maxAttempts = normalizePositiveInteger(options.retry?.maxAttempts, 3);
  const backoffMs = normalizeNonNegativeInteger(options.retry?.backoffMs, 1000);
  const maxBackoffMs = normalizeNonNegativeInteger(options.retry?.maxBackoffMs, Number.MAX_SAFE_INTEGER);
  const backoffStrategy = options.retry?.strategy ?? "linear";

  async function dispatchPendingDetailed(limit?: number): Promise<OutboxDispatchResult> {
    const startedAt = Date.now();
    const span = options.observability?.tracer?.startSpan("foundry.outbox.dispatch", {
      "foundry.outbox.limit": limit ?? 0
    });
    const messages = await repository.listPending(limit);
    const now = options.now?.() ?? new Date();
    const nowMs = now.getTime();
    const result: OutboxDispatchResult = {
      scanned: messages.length,
      dispatched: 0,
      failed: 0,
      skippedByBackoff: 0,
      deadLettered: 0
    };

    let dispatchError: unknown;
    try {
      for (const message of messages) {
        if ((nextAttemptAt.get(message.id) ?? 0) > nowMs) {
          result.skippedByBackoff++;
          stats.skippedByBackoff++;
          continue;
        }

        try {
          const mapped = options.map?.(message) ?? {
            type: message.type,
            payload: message.payload,
            options: {
              actor: message.actor,
              correlationId: message.correlationId,
              traceId: message.traceId,
              metadata: message.metadata
            }
          };
          await eventBus.emit(mapped.type, mapped.payload, mapped.options);
          await repository.markDispatched(message.id, (options.now?.() ?? new Date()).toISOString());
          attempts.delete(message.id);
          nextAttemptAt.delete(message.id);
          result.dispatched++;
          stats.dispatched++;
          options.observability?.metrics?.increment("foundry.outbox.dispatch", 1, { status: "dispatched" });
        } catch (error) {
          const nextAttempts = (attempts.get(message.id) ?? 0) + 1;
          attempts.set(message.id, nextAttempts);
          result.failed++;
          stats.failed++;
          options.observability?.metrics?.increment("foundry.outbox.dispatch", 1, { status: "failed" });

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
            options.observability?.logger?.error({
              message: "Outbox message moved to dead-letter",
              module: "foundry-events",
              action: "foundry.outbox.dispatch",
              attributes: { messageId: message.id, attempts: nextAttempts, type: message.type },
              error
            });
            options.observability?.metrics?.increment("foundry.outbox.dispatch", 1, { status: "dead_lettered" });
            continue;
          }

          const delay = calculateBackoffMs(backoffMs, maxBackoffMs, backoffStrategy, nextAttempts);
          nextAttemptAt.set(message.id, nowMs + delay);
          options.observability?.logger?.warn({
            message: "Outbox message dispatch failed",
            module: "foundry-events",
            action: "foundry.outbox.dispatch",
            attributes: { messageId: message.id, attempts: nextAttempts, nextAttemptInMs: delay, type: message.type },
            error
          });
        }
      }
      span?.setAttribute("foundry.outbox.dispatched", result.dispatched);
      span?.setAttribute("foundry.outbox.failed", result.failed);
      span?.setAttribute("foundry.outbox.dead_lettered", result.deadLettered);
      return result;
    } catch (error) {
      dispatchError = error;
      throw error;
    } finally {
      options.observability?.metrics?.observe("foundry.outbox.dispatch.duration_ms", Date.now() - startedAt);
      span?.end(dispatchError);
    }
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
        skippedByBackoff: stats.skippedByBackoff,
        deadLettered: stats.deadLettered,
        deadLetter: await options.deadLetter?.count?.()
      };
    }
  };
}

function normalizePositiveInteger(value: number | undefined, fallback: number): number {
  return Number.isSafeInteger(value) && value !== undefined && value > 0 ? value : fallback;
}

function normalizeOutboxPayload(payload: unknown): Record<string, unknown> {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    return payload as Record<string, unknown>;
  }
  return { value: payload };
}

function normalizeNonNegativeInteger(value: number | undefined, fallback: number): number {
  return Number.isSafeInteger(value) && value !== undefined && value >= 0 ? value : fallback;
}

function calculateBackoffMs(
  baseBackoffMs: number,
  maxBackoffMs: number,
  strategy: OutboxBackoffStrategy,
  attempts: number
): number {
  const multiplier = strategy === "exponential" ? 2 ** Math.max(0, attempts - 1) : attempts;
  return Math.min(maxBackoffMs, baseBackoffMs * multiplier);
}
