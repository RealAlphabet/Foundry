import assert from "node:assert/strict";
import test from "node:test";
import { createOutboxDispatcher, type EventBus, type OutboxMessage, type OutboxRepository } from "foundry-events";

test("outbox dispatcher publishes pending messages and marks them dispatched", async () => {
  const published: Array<{ type: string; payload: unknown; actorId?: string }> = [];
  const messages: OutboxMessage[] = [
    {
      id: "event-1",
      type: "business.event",
      payload: { ok: true },
      actor: { type: "user", id: "user-1" },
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
      published.push({ type, payload, actorId: options?.actor?.id });
    }
  };

  const dispatcher = createOutboxDispatcher(repository, eventBus, {
    now: () => new Date("2026-06-03T13:00:00.000Z")
  });

  assert.equal(await dispatcher.dispatchPending(), 1);
  assert.deepEqual(published, [{ type: "business.event", payload: { ok: true }, actorId: "user-1" }]);
  assert.equal(messages[0]?.dispatchedAt, "2026-06-03T13:00:00.000Z");
  assert.equal(await dispatcher.dispatchPending(), 0);
});
