import assert from "node:assert/strict";
import test from "node:test";
import { AclResourceLoaderRegistry, AclRuleRegistry, defineAclResourceLoader, defineAclRule } from "../packages/foundry-acl/src/index.js";
import { definePolicy, PolicyRegistry } from "../packages/foundry-policy/src/index.js";
import {
  ActionPipeline,
  createNoopObservability,
  FoundryModuleRegistry,
  FoundryModuleRegistryError,
  type FoundryRuntime
} from "../src/index.js";

function testRuntime(options: {
  policies?: PolicyRegistry;
  acl?: { rules: AclRuleRegistry; loaders: AclResourceLoaderRegistry };
} = {}) {
  const observability = createNoopObservability();
  const actions = new ActionPipeline({
    observability,
    policies: options.policies,
    acl: options.acl ? { engine: options.acl.rules, resources: options.acl.loaders } : undefined
  });
  const runtime: FoundryRuntime = {
    app: {} as FoundryRuntime["app"],
    observability,
    actions,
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
  return { runtime, modules, actions, observability };
}

test("module registry rejects duplicate modules", async () => {
  const { modules } = testRuntime();
  await modules.register({ name: "sample", register() {} });

  await assert.rejects(
    () => modules.register({ name: "sample", register() {} }),
    (error) => error instanceof FoundryModuleRegistryError && error.code === "module_already_registered"
  );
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
    { userId: "intruder", target: { type: "resource", id: "r1" } },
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
