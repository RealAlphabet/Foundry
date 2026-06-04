import assert from "node:assert/strict";
import test from "node:test";
import {
  createDataOutboxDeadLetterRepository,
  createDataOutboxRepository,
  createOutboxDispatcher,
  createOutboxPublisher,
  foundryOutboxDataEntities,
  MemoryOutboxDeadLetterRepository,
  type EventBus,
  type OutboxMessage,
  type OutboxRepository
} from "foundry-events";
import { SQLiteDataStore } from "foundry-data";

test("outbox dispatcher publishes pending messages and marks them dispatched", async () => {
  const published: Array<{
    type: string;
    payload: unknown;
    actorId?: string;
    correlationId?: string;
    traceId?: string;
    metadata?: Record<string, unknown>;
  }> = [];
  const messages: OutboxMessage[] = [
    {
      id: "event-1",
      type: "business.event",
      payload: { ok: true },
      actor: { type: "user", id: "user-1" },
      correlationId: "corr-1",
      traceId: "trace-1",
      metadata: { requestId: "req-1" },
      createdAt: "2026-06-03T12:00:00.000Z"
    }
  ];
  const repository: OutboxRepository = {
    async append() {
      throw new Error("append is not used by dispatcher");
    },
    async listPending() {
      return messages.filter((message) => !message.dispatchedAt);
    },
    async markDispatched(id, dispatchedAt) {
      const message = messages.find((candidate) => candidate.id === id);
      if (message) message.dispatchedAt = dispatchedAt;
    }
  };
  const eventBus: EventBus = {
    async emit(type, payload, options) {
      published.push({
        type,
        payload,
        actorId: options?.actor?.id,
        correlationId: options?.correlationId,
        traceId: options?.traceId,
        metadata: options?.metadata
      });
    }
  };

  const dispatcher = createOutboxDispatcher(repository, eventBus, {
    now: () => new Date("2026-06-03T13:00:00.000Z")
  });

  assert.equal(await dispatcher.dispatchPending(), 1);
  assert.deepEqual(published, [
    {
      type: "business.event",
      payload: { ok: true },
      actorId: "user-1",
      correlationId: "corr-1",
      traceId: "trace-1",
      metadata: { requestId: "req-1" }
    }
  ]);
  assert.equal(messages[0]?.dispatchedAt, "2026-06-03T13:00:00.000Z");
  assert.equal(await dispatcher.dispatchPending(), 0);
});

test("outbox dispatcher supports detailed retry and dead-letter results", async () => {
  const messages: OutboxMessage[] = [
    {
      id: "event-1",
      type: "business.event",
      payload: { ok: false },
      createdAt: "2026-06-03T12:00:00.000Z"
    }
  ];
  const deadLetters = new MemoryOutboxDeadLetterRepository();
  const repository: OutboxRepository = {
    async append() {
      throw new Error("append is not used by dispatcher");
    },
    async listPending() {
      return messages.filter((message) => !message.dispatchedAt);
    },
    async markDispatched(id, dispatchedAt) {
      const message = messages.find((candidate) => candidate.id === id);
      if (message) message.dispatchedAt = dispatchedAt;
    },
    async countPending() {
      return messages.filter((message) => !message.dispatchedAt).length;
    }
  };
  const eventBus: EventBus = {
    async emit() {
      throw new Error("publisher_down");
    }
  };
  let nowMs = new Date("2026-06-03T13:00:00.000Z").getTime();
  const dispatcher = createOutboxDispatcher(repository, eventBus, {
    now: () => new Date(nowMs),
    retry: { maxAttempts: 2, backoffMs: 1000 },
    deadLetter: deadLetters
  });

  assert.deepEqual(await dispatcher.dispatchPendingDetailed?.(), {
    scanned: 1,
    dispatched: 0,
    failed: 1,
    skippedByBackoff: 0,
    deadLettered: 0
  });
  assert.deepEqual(await dispatcher.dispatchPendingDetailed?.(), {
    scanned: 1,
    dispatched: 0,
    failed: 0,
    skippedByBackoff: 1,
    deadLettered: 0
  });

  nowMs += 1000;
  assert.deepEqual(await dispatcher.dispatchPendingDetailed?.(), {
    scanned: 1,
    dispatched: 0,
    failed: 1,
    skippedByBackoff: 0,
    deadLettered: 1
  });
  assert.equal((await deadLetters.count()), 1);
  assert.equal(deadLetters.list()[0]?.error, "publisher_down");
  assert.equal(messages[0]?.dispatchedAt, "2026-06-03T13:00:01.000Z");
  assert.deepEqual(await dispatcher.diagnostics?.(), {
    pending: 0,
    dispatched: 0,
    failed: 2,
    skippedByBackoff: 1,
    deadLettered: 1,
    deadLetter: 1
  });
});

test("outbox dispatcher supports exponential backoff with max delay and observability ports", async () => {
  const messages: OutboxMessage[] = [
    {
      id: "event-1",
      type: "business.event",
      payload: { ok: false },
      createdAt: "2026-06-03T12:00:00.000Z"
    }
  ];
  const repository: OutboxRepository = {
    async append() {
      throw new Error("append is not used by dispatcher");
    },
    async listPending() {
      return messages.filter((message) => !message.dispatchedAt);
    },
    async markDispatched(id, dispatchedAt) {
      const message = messages.find((candidate) => candidate.id === id);
      if (message) message.dispatchedAt = dispatchedAt;
    }
  };
  const eventBus: EventBus = {
    async emit() {
      throw new Error("publisher_down");
    }
  };
  const warnings: string[] = [];
  const metrics: Array<{ name: string; value: number; tags?: Record<string, unknown> }> = [];
  const spans: Array<{ name: string; ended: number; attributes: Record<string, unknown> }> = [];
  let nowMs = new Date("2026-06-03T13:00:00.000Z").getTime();
  const dispatcher = createOutboxDispatcher(repository, eventBus, {
    now: () => new Date(nowMs),
    retry: { maxAttempts: 10, backoffMs: 100, maxBackoffMs: 250, strategy: "exponential" },
    observability: {
      logger: {
        warn(event) {
          warnings.push(event.message);
        },
        error(event) {
          warnings.push(event.message);
        }
      },
      metrics: {
        increment(name, value = 1, tags) {
          metrics.push({ name, value, tags });
        },
        observe(name, value, tags) {
          metrics.push({ name, value, tags });
        }
      },
      tracer: {
        startSpan(name) {
          const span = { name, ended: 0, attributes: {} as Record<string, unknown> };
          spans.push(span);
          return {
            setAttribute(key, value) {
              span.attributes[key] = value;
            },
            end() {
              span.ended++;
            }
          };
        }
      }
    }
  });

  await dispatcher.dispatchPendingDetailed?.();
  nowMs += 99;
  assert.equal((await dispatcher.dispatchPendingDetailed?.())?.skippedByBackoff, 1);
  nowMs += 1;
  await dispatcher.dispatchPendingDetailed?.();
  nowMs += 199;
  assert.equal((await dispatcher.dispatchPendingDetailed?.())?.skippedByBackoff, 1);
  nowMs += 1;
  await dispatcher.dispatchPendingDetailed?.();
  nowMs += 249;
  assert.equal((await dispatcher.dispatchPendingDetailed?.())?.skippedByBackoff, 1);

  assert.equal(warnings.filter((message) => message === "Outbox message dispatch failed").length, 3);
  assert.ok(metrics.some((point) => point.name === "foundry.outbox.dispatch"));
  assert.ok(metrics.some((point) => point.name === "foundry.outbox.dispatch.duration_ms"));
  assert.equal(spans.length >= 1, true);
  assert.equal(spans.every((span) => span.ended === 1), true);
});

test("data-backed outbox repository appends lists marks and counts messages", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  try {
    await data.migrate({ entities: foundryOutboxDataEntities });
    const outbox = createDataOutboxRepository(data);
    const message = await outbox.append({
      type: "auth.event",
      payload: { userId: "user-1" },
      actor: { type: "user", id: "user-1" },
      correlationId: "corr-1",
      traceId: "trace-1",
      metadata: { requestId: "req-1" }
    });

    assert.equal(await outbox.countPending?.(), 1);
    assert.deepEqual(await outbox.listPending(), [message]);

    await outbox.markDispatched(message.id, "2026-06-04T10:00:00.000Z");
    assert.equal(await outbox.countPending?.(), 0);
    assert.deepEqual(await outbox.listPending(), []);
  } finally {
    await data.close?.();
  }
});

test("data-backed outbox dispatcher and dead-letter repository work together", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  try {
    await data.migrate({ entities: foundryOutboxDataEntities });
    const outbox = createDataOutboxRepository(data);
    const deadLetter = createDataOutboxDeadLetterRepository(data);
    await createOutboxPublisher(outbox).emit("storage.event", { objectId: "object-1" }, { actorId: "user-1" });
    const dispatcher = createOutboxDispatcher(outbox, {
      async emit() {
        throw new Error("event_bus_down");
      }
    }, {
      retry: { maxAttempts: 1 },
      deadLetter,
      now: () => new Date("2026-06-04T10:00:00.000Z")
    });

    assert.deepEqual(await dispatcher.dispatchPendingDetailed?.(), {
      scanned: 1,
      dispatched: 0,
      failed: 1,
      skippedByBackoff: 0,
      deadLettered: 1
    });
    assert.equal(await deadLetter.count?.(), 1);
    assert.equal(await outbox.countPending?.(), 0);
  } finally {
    await data.close?.();
  }
});
