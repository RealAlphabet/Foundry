import assert from "node:assert/strict";
import test from "node:test";
import type { EventBus, OutboxMessage, OutboxRepository } from "../packages/foundry-events/src/index.js";
import { AclResourceLoaderRegistry, AclRuleRegistry, defineAclResourceLoader, defineAclRule } from "../packages/foundry-acl/src/index.js";
import { defineEntity, field, FoundryDataRuntime, SQLiteDataStore } from "../packages/foundry-data/src/index.js";
import { definePolicy, PolicyRegistry } from "../packages/foundry-policy/src/index.js";
import { GovernanceRegistry } from "../packages/foundry-governance/src/index.js";
import {
  ActionPipeline,
  createFoundryKernel,
  createNoopObservability,
  FoundryModuleRegistry,
  FoundryModuleRegistryError,
  type FoundryRuntime
} from "../src/index.js";
import { OutboxDispatchWorker } from "../src/outbox-worker.js";

function testRuntime(options: {
  policies?: PolicyRegistry;
  acl?: { rules: AclRuleRegistry; loaders: AclResourceLoaderRegistry };
  data?: FoundryDataRuntime;
} = {}) {
  const observability = createNoopObservability();
  const governance = new GovernanceRegistry();
  const actions = new ActionPipeline({
    observability,
    policies: options.policies,
    acl: options.acl ? { engine: options.acl.rules, resources: options.acl.loaders } : undefined
  });
  const runtime: FoundryRuntime = {
    app: {} as FoundryRuntime["app"],
    lifecycle: {
      registerWorker() {},
      async start() {},
      async stop() {},
      async dispose() {},
      state() {
        return { started: false, disposed: false, workers: [] };
      }
    },
    observability,
    governance,
    http: {},
    actions,
    data: options.data,
    services: {},
    repositories: {},
    mount() {}
  };
  const modules = new FoundryModuleRegistry({
    runtime,
    policies: options.policies,
    acl: options.acl,
    providedDependencies: ["foundation-core"]
  });
  runtime.modules = modules;
  return { runtime, modules, actions, observability, governance };
}

test("module registry rejects duplicate modules", async () => {
  const { modules } = testRuntime();
  await modules.register({ name: "sample", register() {} });

  await assert.rejects(
    () => modules.register({ name: "sample", register() {} }),
    (error) => error instanceof FoundryModuleRegistryError && error.code === "module_already_registered"
  );
});

test("foundry kernel lifecycle starts stops and disposes module workers in order", async () => {
  const kernel = createFoundryKernel();
  const events: string[] = [];

  await kernel.register({
    name: "worker-module-a",
    workers: [
      {
        name: "worker-a",
        start() {
          events.push("start-a");
        },
        stop() {
          events.push("stop-a");
        },
        dispose() {
          events.push("dispose-a");
        }
      }
    ],
    register() {}
  });
  await kernel.register({
    name: "worker-module-b",
    workers: [
      {
        name: "worker-b",
        start() {
          events.push("start-b");
        },
        stop() {
          events.push("stop-b");
        },
        dispose() {
          events.push("dispose-b");
        }
      }
    ],
    register() {}
  });

  assert.deepEqual(kernel.runtime.lifecycle.state(), {
    started: false,
    disposed: false,
    workers: ["worker-a", "worker-b"]
  });

  await kernel.start();
  await kernel.start();
  await kernel.stop();
  await kernel.stop();
  await kernel.dispose();
  await kernel.dispose();

  assert.deepEqual(events, [
    "start-a",
    "start-b",
    "stop-b",
    "stop-a",
    "dispose-b",
    "dispose-a"
  ]);
  assert.deepEqual(kernel.runtime.lifecycle.state(), {
    started: false,
    disposed: true,
    workers: ["worker-a", "worker-b"]
  });
});

test("foundry kernel can use security without installing auth", async () => {
  const calls: string[] = [];
  const kernel = createFoundryKernel({
    actions: {
      security: {
        async interruptIfNeeded(action, input) {
          calls.push(`${action}:${input?.subjectKey ?? "none"}`);
          return {
            status: "blocked",
            reason: "security_blocked",
            message: "Security blocked"
          };
        },
        async consumeFlow() {}
      }
    }
  });

  const result = await kernel.actions.run(
    "storage.object.create_upload",
    { subjectKey: "user:user-1" },
    () => "never"
  );

  assert.deepEqual(calls, ["storage.object.create_upload:user:user-1"]);
  assert.deepEqual(result, {
    status: "blocked",
    reason: "security_blocked",
    message: "Security blocked"
  });
  await kernel.dispose();
});

test("runtime actions setSecurity can replace kernel security", async () => {
  const kernel = createFoundryKernel({
    actions: {
      security: {
        async interruptIfNeeded() {
          return {
            status: "blocked",
            reason: "initial_security"
          };
        },
        async consumeFlow() {}
      }
    }
  });

  kernel.actions.setSecurity({
    async interruptIfNeeded() {
      return null;
    },
    async consumeFlow() {}
  });

  const result = await kernel.actions.run("business.coupon.redeem", {}, () => "redeemed");

  assert.equal(result, "redeemed");
  await kernel.dispose();
});

test("foundry kernel exposes global outbox dispatcher health and diagnostics", async () => {
  const emitted: string[] = [];
  const bus: EventBus = {
    async emit(type) {
      emitted.push(type);
    }
  };
  const repository = new MemoryOutboxRepository([
    {
      id: "evt-1",
      type: "sample.created",
      payload: { id: "sample" },
      createdAt: new Date().toISOString()
    }
  ]);
  const kernel = createFoundryKernel({
    events: {
      bus,
      outbox: repository,
      worker: { enabled: false }
    }
  });

  assert.equal(kernel.services.events, bus);
  assert.equal(kernel.repositories.outbox, repository);
  assert.equal(await (kernel.services.outboxDispatcher as { dispatchPending(limit?: number): Promise<number> }).dispatchPending(), 1);
  assert.deepEqual(emitted, ["sample.created"]);
  assert.deepEqual(await kernel.observability.diagnostics.collect(), {
    outbox: {
      pending: 0,
      dispatched: 1,
      failed: 0,
      skippedByBackoff: 0,
      deadLettered: 0,
      deadLetter: undefined
    }
  });
  assert.deepEqual(await kernel.observability.health.run(), {
    "outbox.pending": { status: "ok", details: { pending: 0 } }
  });
  await kernel.dispose();
});

test("outbox dispatch worker emits optional observability metrics", async () => {
  const points: Array<{ name: string; tags?: Record<string, unknown> }> = [];
  let calls = 0;
  const worker = new OutboxDispatchWorker(
    {
      async dispatchPending() {
        calls++;
        return 2;
      }
    },
    1,
    10,
    {
      metrics: {
        increment(name, _value, tags) {
          points.push({ name, tags });
        },
        observe(name, _value, tags) {
          points.push({ name, tags });
        }
      }
    }
  );

  worker.start();
  await new Promise((resolve) => setTimeout(resolve, 10));
  worker.stop();

  assert.ok(calls > 0);
  assert.ok(points.some((point) => point.name === "foundry.outbox.worker.tick"));
  assert.ok(points.some((point) => point.name === "foundry.outbox.worker.duration_ms"));
  assert.ok(points.some((point) => point.name === "foundry.outbox.worker.dispatched"));
});

class MemoryOutboxRepository implements OutboxRepository {
  constructor(private readonly messages: OutboxMessage[]) {}

  async append(input: Omit<OutboxMessage, "id" | "createdAt" | "dispatchedAt">): Promise<OutboxMessage> {
    const message = {
      ...input,
      id: `evt-${this.messages.length + 1}`,
      createdAt: new Date().toISOString()
    };
    this.messages.push(message);
    return message;
  }

  async listPending(limit = 100): Promise<OutboxMessage[]> {
    return this.messages.filter((message) => !message.dispatchedAt).slice(0, limit);
  }

  async markDispatched(id: string, dispatchedAt = new Date().toISOString()): Promise<void> {
    const message = this.messages.find((candidate) => candidate.id === id);
    if (message) {
      message.dispatchedAt = dispatchedAt;
    }
  }

  async countPending(): Promise<number> {
    return (await this.listPending()).length;
  }
}

test("foundry kernel starts without identity services", async () => {
  const store = new SQLiteDataStore({ path: ":memory:" });
  const kernel = createFoundryKernel({ data: { store } });

  assert.equal(kernel.services.auth, undefined);
  assert.ok(kernel.runtime.data);
  await kernel.register({
    name: "kernel-module",
    register(runtime) {
      runtime.services.kernelModule = true;
    }
  });
  assert.equal(kernel.services.kernelModule, true);
  kernel.close();
});

test("module registry rejects data declarations without data runtime", async () => {
  const { modules } = testRuntime();
  const entity = defineEntity("module.needs_data", {
    collection: "module_needs_data",
    fields: {
      id: field.id()
    }
  });

  await assert.rejects(
    () => modules.register({
      name: "needs-data",
      data: { entities: [entity] },
      register() {}
    }),
    (error) => error instanceof FoundryModuleRegistryError && error.code === "module_data_runtime_required"
  );
});

test("module registry registers declared data before module register", async () => {
  const data = new FoundryDataRuntime({ store: new SQLiteDataStore({ path: ":memory:" }) });
  const { modules } = testRuntime({ data });
  const entity = defineEntity("module.record", {
    collection: "module_records",
    fields: {
      id: field.id(),
      name: field.text()
    }
  });
  const events: string[] = [];

  await modules.register({
    name: "data-module",
    data: { entities: [entity] },
    async register() {
      await data.store.repo(entity).create({ name: "ready" });
      events.push("register");
    }
  });

  assert.deepEqual(events, ["register"]);
  assert.equal(await data.store.repo(entity).count(), 1);
  assert.deepEqual(data.listModules().map((module) => module.name), ["data-module"]);
  await data.store.close?.();
});

test("module registry rejects missing required dependencies", async () => {
  const { modules } = testRuntime();

  await assert.rejects(
    () => modules.register({
      name: "dependent",
      dependencies: [{ name: "missing-package" }],
      register() {}
    }),
    (error) => error instanceof FoundryModuleRegistryError && error.code === "module_dependency_missing"
  );
});

test("module registry registers declared actions before module register", async () => {
  const events: string[] = [];
  const { modules, actions } = testRuntime();

  await modules.register({
    name: "action-module",
    actions: [{ name: "module.action" }],
    async register() {
      const result = await actions.run("module.action", {}, () => {
        events.push("handler");
        return "ok";
      });
      events.push(String(result));
    }
  });

  assert.deepEqual(events, ["handler", "ok"]);
});

test("module registry registers declared policies", async () => {
  const policies = new PolicyRegistry();
  const { modules, actions } = testRuntime({ policies });

  await modules.register({
    name: "policy-module",
    actions: [
      {
        name: "module.policy-action",
        policies: { refs: [{ name: "target.blocked" }] }
      }
    ],
    policies: [
      definePolicy("target.blocked", {
        evaluate() {
          return { effect: "deny", reason: "target_blocked", publicMessage: "Target blocked" };
        }
      })
    ],
    register() {}
  });

  const result = await actions.run("module.policy-action", {}, () => "never");
  assert.deepEqual(result, {
    status: "blocked",
    reason: "target_blocked",
    message: "Target blocked",
    retryAfterSeconds: undefined
  });
});

test("module registry registers declared ACL rules and resource loaders", async () => {
  const acl = { rules: new AclRuleRegistry(), loaders: new AclResourceLoaderRegistry() };
  const { modules, actions } = testRuntime({ acl });

  await modules.register({
    name: "acl-module",
    actions: [{ name: "module.acl-action", acl: "required" }],
    acl: {
      rules: [
        defineAclRule({
          name: "resource.owner-only",
          evaluate(ctx) {
            return ctx.resource.owner?.id === ctx.subject.id
              ? { allowed: true }
              : { allowed: false, reason: "resource_forbidden", publicMessage: "Resource forbidden" };
          }
        })
      ],
      loaders: [
        defineAclResourceLoader({
          type: "resource",
          load(ctx) {
            return { type: "resource", id: ctx.ref.id, owner: { type: "user", id: "owner" } };
          }
        })
      ]
    },
    register() {}
  });

  const result = await actions.run(
    "module.acl-action",
    { subject: { type: "user", id: "intruder" }, target: { type: "resource", id: "r1" } },
    () => "never"
  );
  assert.deepEqual(result, {
    status: "blocked",
    reason: "resource_forbidden",
    message: "Resource forbidden"
  });
});

test("module registry registers observability declarations before module register", async () => {
  const { modules, observability } = testRuntime();
  const events: string[] = [];

  await modules.register({
    name: "observability-module",
    observability: {
      healthChecks: [
        {
          name: "module.health",
          async check() {
            events.push("health");
            return { status: "ok" };
          }
        }
      ],
      diagnostics: [
        {
          name: "module.diagnostics",
          async collect() {
            events.push("diagnostics");
            return { ready: true };
          }
        }
      ]
    },
    register() {}
  });

  assert.deepEqual(await observability.health.run(), { "module.health": { status: "ok" } });
  assert.deepEqual(await observability.diagnostics.collect(), { "module.diagnostics": { ready: true } });
  assert.deepEqual(events, ["health", "diagnostics"]);
});

test("module registry registers governance descriptors before module register", async () => {
  const { modules, governance } = testRuntime();
  const events: string[] = [];

  await modules.register({
    name: "governance-module",
    governance: {
      resources: [
        {
          key: "governance.sample",
          module: "governance-module",
          mutations: [{ type: "readonly" }]
        }
      ]
    },
    register() {
      assert.ok(governance.get("governance.sample"));
      events.push("register");
    }
  });

  assert.deepEqual(events, ["register"]);
  assert.equal(governance.get("governance.sample")?.module, "governance-module");
});
