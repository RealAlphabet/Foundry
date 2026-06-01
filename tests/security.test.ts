import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { SQLiteConnection } from "../src/infrastructure/sqlite/database.js";
import { SQLiteAuthFlowManager } from "../src/infrastructure/sqlite/sqlite-auth-flow-manager.js";
import { SQLiteRateLimitStore } from "../src/infrastructure/sqlite/sqlite-rate-limit-store.js";
import {
  MemoryAuthFlowManager,
  PasskeyChallengeVerifier,
  PasskeyService,
  SimplePasswordPolicy,
} from "../src/index.js";
import { FlowConcurrencyCheck } from "../src/core/security/flow-concurrency.js";
import { MemoryRateLimitStore } from "../src/infrastructure/security/memory-rate-limit-store.js";

test("rate limit consumeMany blocks without consuming successful buckets", async () => {
  const store = new MemoryRateLimitStore();
  const now = new Date("2026-06-01T00:00:00.000Z");

  const first = await store.consumeMany({
    now,
    buckets: [
      { key: "global", capacity: 10, refillPeriodMs: 60_000 },
      { key: "account", capacity: 1, refillPeriodMs: 60_000 }
    ]
  });
  assert.equal(first.allowed, true);

  const second = await store.consumeMany({
    now,
    buckets: [
      { key: "global", capacity: 10, refillPeriodMs: 60_000 },
      { key: "account", capacity: 1, refillPeriodMs: 60_000 }
    ]
  });
  assert.equal(second.allowed, false);
  assert.equal(second.blockedKey, "account");

  const third = await store.consume({
    key: "global",
    capacity: 10,
    refillPeriodMs: 60_000,
    now
  });
  assert.equal(third.allowed, true);
});

test("simple password policy rejects weak contextual passwords", async () => {
  const policy = new SimplePasswordPolicy({
    minLength: 10,
    minEntropyBits: 45,
    forbidEmailLocalPart: true,
    forbidUsername: true
  });

  const result = await policy.validate({
    email: "ada@example.com",
    username: "ada",
    password: "ada123"
  });

  assert.equal(result.valid, false);
  assert.ok(result.issues.some((issue) => issue.code === "too_short"));
  assert.ok(result.issues.some((issue) => issue.code === "contains_username"));
});

test("flow concurrency can cancel oldest active flows", async () => {
  const flowManager = new MemoryAuthFlowManager();
  const expiresAt = new Date(Date.now() + 60_000).toISOString();

  await flowManager.create({
    action: "auth.login.password",
    subjectKey: "login:ada",
    challenges: [{ type: "captcha", provider: "noop" }],
    context: {},
    expiresAt
  });
  await flowManager.create({
    action: "auth.login.password",
    subjectKey: "login:ada",
    challenges: [{ type: "captcha", provider: "noop" }],
    context: {},
    expiresAt
  });

  const check = new FlowConcurrencyCheck({
    flowManager,
    maxActive: 2,
    onOverflow: "cancel_oldest"
  });
  const decision = await check.evaluate({
    action: "auth.login.password",
    subjectKey: "login:ada",
    metadata: {},
    completedChallenges: [],
    now: new Date()
  });

  assert.equal(decision.effect, "allow");
  assert.equal((await flowManager.listActive("auth.login.password", "login:ada")).length, 1);
});

test("sqlite auth flow manager persists and consumes flows", async () => {
  const connection = new SQLiteConnection({ path: ":memory:" });
  const manager = new SQLiteAuthFlowManager(connection.db);
  const flow = await manager.create({
    action: "auth.login.password",
    subjectKey: "login:ada",
    challenges: [{ type: "captcha", provider: "noop" }],
    context: {},
    expiresAt: new Date(Date.now() + 60_000).toISOString()
  });

  assert.equal((await manager.get(flow.id))?.id, flow.id);
  await manager.completeChallenge({
    flowId: flow.id,
    challenge: {
      type: "captcha",
      provider: "noop",
      completedAt: new Date().toISOString()
    }
  });
  assert.equal((await manager.get(flow.id))?.status, "completed");
  assert.equal((await manager.consume(flow.id))?.status, "consumed");
  assert.equal(await manager.get(flow.id), null);
  connection.close();
});

test("sqlite rate limit store evaluates shared buckets", async () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE rate_limit_buckets (key TEXT PRIMARY KEY, tokens REAL NOT NULL, updated_at_ms INTEGER NOT NULL)");
  const store = new SQLiteRateLimitStore(db);
  const now = new Date("2026-06-01T00:00:00.000Z");

  assert.equal((await store.consumeMany({
    now,
    buckets: [
      { key: "global", capacity: 10, refillPeriodMs: 60_000 },
      { key: "flow", capacity: 1, refillPeriodMs: 60_000 }
    ]
  })).allowed, true);

  const blocked = await store.consumeMany({
    now,
    buckets: [
      { key: "global", capacity: 10, refillPeriodMs: 60_000 },
      { key: "flow", capacity: 1, refillPeriodMs: 60_000 }
    ]
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.blockedKey, "flow");
  db.close();
});

test("passkey challenge verifier uses server flow challenge and matching user", async () => {
  const passkeyService = {
    async verifyAssertion(assertion: { expectedChallenge?: string }) {
      assert.equal(assertion.expectedChallenge, "server-generated-challenge");
      return "user-1";
    }
  } as PasskeyService;
  const verifier = new PasskeyChallengeVerifier(passkeyService);

  const verified = await verifier.verify(
    {
      flowId: "flow-1",
      type: "passkey",
      payload: {
        credentialId: "credential-1",
        expectedChallenge: "client-should-not-win"
      }
    },
    {
      id: "flow-1",
      action: "auth.login.password",
      subjectKey: "login:user-1",
      status: "pending",
      challenges: [
        {
          type: "passkey",
          payload: {
            challenge: "server-generated-challenge"
          }
        }
      ],
      completedChallenges: [],
      attempts: 0,
      maxAttempts: 5,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      context: {
        userId: "user-1"
      }
    },
    {
      action: "auth.flow.complete:passkey",
      userId: "user-1",
      metadata: {},
      completedChallenges: [],
      now: new Date()
    }
  );

  assert.equal(verified, true);
});
