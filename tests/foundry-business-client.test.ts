import assert from "node:assert/strict";
import test from "node:test";
import { FoundryBusinessClient } from "../packages/foundry-business-client/src/index.js";

test("business client access helpers check active entitlements", async () => {
  const client = new FoundryBusinessClient({
    baseUrl: "http://foundry.test",
    fetch: fakeFetch({
      "/business/entitlements": {
        entitlements: [
          { id: "ent-1", key: "Premium", subject: { type: "user", id: "user-1" }, createdAt: "2026-01-01T00:00:00.000Z" },
          {
            id: "ent-2",
            key: "Expired",
            subject: { type: "user", id: "user-1" },
            expiresAt: "2025-01-01T00:00:00.000Z",
            createdAt: "2024-01-01T00:00:00.000Z"
          }
        ]
      }
    })
  });

  assert.equal(await client.access.hasEntitlement("Premium", { now: "2026-06-02T00:00:00.000Z" }), true);
  assert.equal(await client.access.hasEntitlement("Expired", { now: "2026-06-02T00:00:00.000Z" }), false);
  assert.equal(await client.access.hasAnyEntitlement(["Unknown", "Premium"], { now: "2026-06-02T00:00:00.000Z" }), true);
});

test("business client access helpers check active subscription groups", async () => {
  const client = new FoundryBusinessClient({
    baseUrl: "http://foundry.test",
    fetch: fakeFetch({
      "/business/plans": {
        plans: [
          { id: "plan-premium", key: "premium-monthly", groupKey: "premium", displayName: "Premium Monthly", grants: [], createdAt: "2026-01-01T00:00:00.000Z" },
          { id: "plan-basic", key: "basic", groupKey: "basic", displayName: "Basic", grants: [], createdAt: "2026-01-01T00:00:00.000Z" }
        ]
      },
      "/business/subscriptions?limit=100": {
        subscriptions: [
          {
            id: "sub-premium",
            subject: { type: "user", id: "user-1" },
            planId: "plan-premium",
            status: "active",
            startsAt: "2026-01-01T00:00:00.000Z",
            expiresAt: "2026-12-01T00:00:00.000Z",
            cancelAtPeriodEnd: false
          }
        ]
      }
    })
  });

  assert.equal(await client.access.hasActiveSubscriptionInGroup("premium", { now: "2026-06-02T00:00:00.000Z" }), true);
  assert.equal(await client.access.hasActiveSubscriptionInGroup("basic", { now: "2026-06-02T00:00:00.000Z" }), false);
  assert.equal(await client.access.hasActiveSubscription({ now: "2026-06-02T00:00:00.000Z" }), true);
});

function fakeFetch(routes: Record<string, unknown>): typeof fetch {
  return async (input) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const payload = routes[`${url.pathname}${url.search}`] ?? routes[url.pathname];
    if (!payload) {
      return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    }
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
}
