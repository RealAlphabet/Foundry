import assert from "node:assert/strict";
import test from "node:test";
import {
  ActionPipeline,
  ActionPipelineError
} from "../src/index.js";
import {
  authDataEntities,
  DataAuthFlowManager,
  DataRateLimitStore,
  MemoryAuthFlowManager,
  PasskeyChallengeVerifier,
  PasskeyService,
  SimplePasswordPolicy,
  FlowConcurrencyCheck,
  MemoryRateLimitStore
} from "../packages/foundry-auth/src/index.js";
import {
  MemorySecurityFlowManager,
  SecurityPolicyRegistry,
  SecurityService
} from "../packages/foundry-security/src/index.js";
import { SQLiteDataStore } from "../packages/foundry-data/src/index.js";
import { AclResourceLoaderRegistry, AclRuleRegistry, defineAclResourceLoader, defineAclRule } from "../packages/foundry-acl/src/index.js";
import { definePolicy, PolicyRegistry } from "../packages/foundry-policy/src/index.js";

test("action pipeline returns challenges without running the handler", async () => {
  const events: string[] = [];
  const pipeline = new ActionPipeline({
    security: {
      async interruptIfNeeded() {
        return {
          status: "challenge_required",
          flowId: "flow-1",
          challenges: [{ type: "captcha", provider: "turnstile" }],
          expiresAt: "2026-06-03T12:00:00.000Z"
        };
      },
      async consumeFlow() {
        events.push("consume");
      }
    },
    hooks: {
      beforeAction: () => events.push("before"),
      onChallenge: () => events.push("challenge"),
      afterAction: () => events.push("after")
    }
  });

  const result = await pipeline.run("auth.login.password", { email: "Ada@Example.com" }, () => {
    events.push("handler");
    return "authenticated";
  });

  assert.deepEqual(events, ["before", "challenge", "after"]);
  assert.deepEqual(result, {
    status: "challenge_required",
    flowId: "flow-1",
    challenges: [{ type: "captcha", provider: "turnstile" }],
    expiresAt: "2026-06-03T12:00:00.000Z"
  });
});

test("action pipeline preserves multiple challenges from a check", async () => {
  const events: string[] = [];
  const pipeline = new ActionPipeline();

  const result = await pipeline.run(
    "storage.object.upload",
    { subject: { type: "user", id: "user-1" } },
    () => {
      events.push("handler");
      return "uploaded";
    },
    {
      security: false,
      checks: [
        {
          name: "adaptive_security",
          evaluate() {
            return {
              effect: "challenge",
              flowId: "flow-1",
              expiresAt: "2026-06-03T12:00:00.000Z",
              challenges: [
                { type: "captcha", provider: "turnstile" },
                { type: "custom", name: "device_trust", payload: { reason: "new_device" } }
              ]
            };
          }
        }
      ]
    }
  );

  assert.deepEqual(events, []);
  assert.deepEqual(result, {
    status: "challenge_required",
    flowId: "flow-1",
    expiresAt: "2026-06-03T12:00:00.000Z",
    challenges: [
      { type: "captcha", provider: "turnstile" },
      { type: "custom", name: "device_trust", payload: { reason: "new_device" } }
    ]
  });
});

test("security service can collect multiple challenge checks into one flow", async () => {
  const flowManager = new MemorySecurityFlowManager();
  const security = new SecurityService(
    new SecurityPolicyRegistry({
      "business.purchase": [
        {
          name: "captcha",
          evaluate() {
            return {
              effect: "challenge",
              challenges: [{ type: "captcha", provider: "turnstile" }]
            };
          }
        },
        {
          name: "device_trust",
          evaluate() {
            return {
              effect: "challenge",
              challenges: [{ type: "custom", name: "device_trust", payload: { reason: "new_device" } }]
            };
          }
        }
      ]
    }),
    undefined,
    undefined,
    flowManager,
    [],
    [],
    { challengeMode: "collect_challenges" }
  );

  const interruption = await security.interruptIfNeeded("business.purchase", {
    subject: { type: "user", id: "user-1" }
  });

  assert.equal(interruption?.status, "challenge_required");
  assert.deepEqual(interruption?.challenges, [
    { type: "captcha", provider: "turnstile" },
    { type: "custom", name: "device_trust", payload: { reason: "new_device" } }
  ]);
  const flow = await flowManager.get(interruption!.flowId);
  assert.deepEqual(flow?.challenges, interruption?.challenges);
});

test("action pipeline wraps required transactions and consumes completed flows", async () => {
  const events: string[] = [];
  const pipeline = new ActionPipeline({
    security: {
      async interruptIfNeeded() {
        return null;
      },
      async consumeFlow(input) {
        events.push(`consume:${input.flowId}:${input.action}:${input.subjectKey}`);
      }
    },
    transactionManager: {
      async run(work) {
        events.push("tx:start");
        const result = await work();
        events.push("tx:end");
        return result;
      }
    },
    hooks: {
      beforeAction: () => events.push("before"),
      onCommitted: () => events.push("committed"),
      afterAction: () => events.push("after")
    }
  });
  pipeline.register({
    name: "security.backupCodes.regenerate",
    transaction: "required",
    consumeFlowOnSuccess: true
  });

  const result = await pipeline.run(
    "security.backupCodes.regenerate",
    { flowId: "flow-1", subjectKey: "user:user-1" },
    () => {
      events.push("handler");
      return "regenerated";
    }
  );

  assert.equal(result, "regenerated");
  assert.deepEqual(events, [
    "before",
    "tx:start",
    "handler",
    "tx:end",
    "consume:flow-1:security.backupCodes.regenerate:user:user-1",
    "committed",
    "after"
  ]);
});

test("action pipeline forwards target and request context to security checks", async () => {
  let seenInput: Record<string, unknown> | undefined;
  const pipeline = new ActionPipeline({
    security: {
      async interruptIfNeeded(_action, input) {
        seenInput = input;
        return null;
      },
      async consumeFlow() {}
    }
  });

  await pipeline.run(
    "storage.object.download",
    {
      subject: { type: "user", id: "user-1" },
      target: { type: "storage.object", id: "object-1" },
      request: { method: "GET", path: "/storage/objects/object-1/download", route: "/objects/:id/download" }
    },
    () => "downloaded"
  );

  assert.deepEqual(seenInput?.target, { type: "storage.object", id: "object-1" });
  assert.deepEqual(seenInput?.request, {
    method: "GET",
    path: "/storage/objects/object-1/download",
    route: "/objects/:id/download"
  });
});

test("action pipeline evaluates generic policies before running the handler", async () => {
  const events: string[] = [];
  const policies = new PolicyRegistry([
    definePolicy<{ blockedTargetId: string }>("target.not-blocked", {
      validateConfig(config) {
        if (!config || typeof config !== "object" || typeof (config as { blockedTargetId?: unknown }).blockedTargetId !== "string") {
          throw new Error("blockedTargetId is required");
        }
        return config as { blockedTargetId: string };
      },
      evaluate(ctx, config) {
        events.push(`policy:${ctx.target?.id ?? "none"}`);
        if (ctx.target?.id === config.blockedTargetId) {
          return {
            effect: "deny",
            reason: "target_blocked",
            publicMessage: "Target is blocked"
          };
        }
        return { effect: "allow" };
      }
    })
  ]);
  const pipeline = new ActionPipeline({ policies });
  pipeline.register({
    name: "storage.object.delete",
    policies: {
      refs: [{ name: "target.not-blocked", config: { blockedTargetId: "object-1" } }]
    }
  });

  const result = await pipeline.run(
    "storage.object.delete",
    { subject: { type: "user", id: "user-1" }, target: { type: "storage.object", id: "object-1" } },
    () => {
      events.push("handler");
      return "deleted";
    }
  );

  assert.deepEqual(events, ["policy:object-1"]);
  assert.deepEqual(result, {
    status: "blocked",
    reason: "target_blocked",
    message: "Target is blocked",
    retryAfterSeconds: undefined
  });
});

test("acl registry denies when a matching rule rejects access", async () => {
  const acl = new AclRuleRegistry([
    defineAclRule({
      name: "storage.object.owner-can-delete",
      evaluate(ctx) {
        if (ctx.action !== "storage.object.delete") return { allowed: true };
        return ctx.resource.owner?.type === ctx.subject.type && ctx.resource.owner.id === ctx.subject.id
          ? { allowed: true }
          : { allowed: false, reason: "storage_object_delete_forbidden" };
      }
    })
  ]);

  const decision = await acl.can({
    subject: { type: "user", id: "user-1" },
    action: "storage.object.delete",
    resource: {
      type: "storage.object",
      id: "object-1",
      owner: { type: "user", id: "user-2" }
    },
    now: new Date()
  });

  assert.deepEqual(decision, {
    allowed: false,
    reason: "storage_object_delete_forbidden"
  });
});

test("action pipeline loads ACL resources and blocks before running the handler", async () => {
  const events: string[] = [];
  const resources = new AclResourceLoaderRegistry([
    defineAclResourceLoader({
      type: "storage.object",
      load(ctx) {
        events.push(`load:${ctx.ref.id}:${ctx.subject?.id}`);
        return {
          type: ctx.ref.type,
          id: ctx.ref.id,
          owner: { type: "user", id: "user-2" },
          attributes: { bucketId: "bucket-1" }
        };
      }
    })
  ]);
  const acl = new AclRuleRegistry([
    defineAclRule({
      name: "storage.object.owner-can-delete",
      evaluate(ctx) {
        events.push(`acl:${ctx.resource.id}:${ctx.resource.owner?.id}`);
        return ctx.resource.owner?.id === ctx.subject.id
          ? { allowed: true }
          : { allowed: false, reason: "storage_object_delete_forbidden", publicMessage: "You cannot delete this object" };
      }
    })
  ]);
  const pipeline = new ActionPipeline({
    acl: { engine: acl, resources }
  });
  pipeline.register({ name: "storage.object.delete", acl: "required" });

  const result = await pipeline.run(
    "storage.object.delete",
    { subject: { type: "user", id: "user-1" }, target: { type: "storage.object", id: "object-1" } },
    () => {
      events.push("handler");
      return "deleted";
    }
  );

  assert.deepEqual(events, ["load:object-1:user-1", "acl:object-1:user-2"]);
  assert.deepEqual(result, {
    status: "blocked",
    reason: "storage_object_delete_forbidden",
    message: "You cannot delete this object"
  });
});

test("action pipeline fails required ACL without an ACL engine", async () => {
  const pipeline = new ActionPipeline();
  pipeline.register({ name: "storage.object.delete", acl: "required" });

  await assert.rejects(
    () => pipeline.run("storage.object.delete", { subject: { type: "user", id: "user-1" }, target: { type: "storage.object", id: "object-1" } }, () => "deleted"),
    (error) =>
      error instanceof ActionPipelineError &&
      error.code === "action_acl_engine_required"
  );
});

test("action pipeline resolves transaction managers per action before global", async () => {
  const events: string[] = [];
  const globalManager = {
    async run<T>(work: () => Promise<T> | T): Promise<T> {
      events.push("global:start");
      const result = await work();
      events.push("global:end");
      return result;
    }
  };
  const actionManager = {
    async run<T>(work: () => Promise<T> | T): Promise<T> {
      events.push("action:start");
      const result = await work();
      events.push("action:end");
      return result;
    }
  };
  const pipeline = new ActionPipeline({ transactionManager: globalManager });
  pipeline.register({
    name: "storage.object.delete",
    transaction: "required",
    transactionManager: actionManager
  });

  const result = await pipeline.run("storage.object.delete", {}, () => {
    events.push("handler");
    return "deleted";
  });

  assert.equal(result, "deleted");
  assert.deepEqual(events, ["action:start", "handler", "action:end"]);
});

test("action pipeline supports run-level transaction manager overrides", async () => {
  const events: string[] = [];
  const pipeline = new ActionPipeline({
    transactionManager: {
      async run(work) {
        events.push("global");
        return work();
      }
    }
  });

  await pipeline.run(
    "business.ledger.adjust",
    {},
    () => {
      events.push("handler");
      return "adjusted";
    },
    {
      transaction: "required",
      transactionManager: {
        async run(work) {
          events.push("run:start");
          const result = await work();
          events.push("run:end");
          return result;
        }
      }
    }
  );

  assert.deepEqual(events, ["run:start", "handler", "run:end"]);
});

test("action pipeline fails required transactions without a transaction manager", async () => {
  const pipeline = new ActionPipeline();
  pipeline.register({ name: "business.ledger.adjust", transaction: "required" });

  await assert.rejects(
    () => pipeline.run("business.ledger.adjust", {}, () => "never"),
    (error) =>
      error instanceof ActionPipelineError &&
      error.code === "action_transaction_required"
  );
});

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

test("data auth flow manager persists and consumes flows", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  await data.migrate({ entities: authDataEntities });
  const manager = new DataAuthFlowManager(data);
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
  await data.close();
});

test("data rate limit store evaluates shared buckets", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  await data.migrate({ entities: authDataEntities });
  const store = new DataRateLimitStore(data);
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
  await data.close();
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
