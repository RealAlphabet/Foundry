import assert from "node:assert/strict";
import test from "node:test";
import {
  GovernanceRegistry,
  GovernanceRegistryError,
  type GovernanceResourceDescriptor
} from "../packages/foundry-governance/src/index.js";
import { authGovernanceResources } from "../packages/foundry-auth/src/index.js";
import { oauth2GovernanceResources } from "../packages/foundry-oauth2/src/index.js";
import { businessGovernanceResources } from "../packages/foundry-business/src/index.js";
import { storageGovernanceResources } from "../packages/foundry-storage/src/index.js";

test("governance registry rejects duplicate resource keys", () => {
  const registry = new GovernanceRegistry();
  const resource = readonlyResource("sample.resource");
  registry.register(resource);

  assert.throws(
    () => registry.register(resource),
    (error) => error instanceof GovernanceRegistryError && error.code === "governance_resource_duplicate"
  );
});

test("governance registry rejects data.patch without allowed fields", () => {
  const registry = new GovernanceRegistry();

  assert.throws(
    () => registry.register({
      key: "sample.patch",
      module: "test",
      mutations: [{ type: "data.patch", allowedFields: [] }]
    }),
    (error) => error instanceof GovernanceRegistryError && error.code === "governance_patch_allowed_fields_required"
  );
});

test("governance registry rejects subject refs without privacy descriptors", () => {
  const registry = new GovernanceRegistry();

  assert.throws(
    () => registry.register({
      key: "sample.subject",
      module: "test",
      fields: {
        subject: { subjectRef: true }
      },
      mutations: [{ type: "readonly" }]
    }),
    (error) => error instanceof GovernanceRegistryError && error.code === "governance_subject_privacy_required"
  );
});

test("governance registry accepts runtime action transitions", () => {
  const registry = new GovernanceRegistry();
  registry.register({
    key: "sample.transition",
    module: "test",
    transitions: [
      {
        key: "activate",
        mutation: { type: "runtime.action", action: "sample.activate" }
      }
    ]
  });

  assert.equal(registry.get("sample.transition")?.transitions?.[0]?.mutation.type, "runtime.action");
});

test("governance registry validates executable metric and read model descriptors", () => {
  const registry = new GovernanceRegistry();

  assert.throws(
    () =>
      registry.register({
        key: "sample.metric",
        module: "test",
        metrics: [{ key: "sample.metric.total" }]
      }),
    (error) => error instanceof GovernanceRegistryError && error.code === "governance_executable_source_required"
  );

  assert.throws(
    () =>
      registry.register({
        key: "sample.read_model",
        module: "test",
        readModels: [
          {
            key: "sample.read_model.list",
            source: { type: "repository.read_model", name: "sample.list" },
            parameters: [
              { name: "subject", type: "subject" },
              { name: "subject", type: "subject" }
            ]
          }
        ]
      }),
    (error) => error instanceof GovernanceRegistryError && error.code === "governance_parameter_duplicate"
  );

  assert.throws(
    () =>
      registry.register({
        key: "sample.enum",
        module: "test",
        readModels: [
          {
            key: "sample.enum.list",
            source: { type: "repository.read_model", name: "sample.enum" },
            parameters: [{ name: "status", type: "enum" }]
          }
        ]
      }),
    (error) => error instanceof GovernanceRegistryError && error.code === "governance_parameter_enum_values_required"
  );

  assert.throws(
    () =>
      registry.register({
        key: "sample.pagination",
        module: "test",
        readModels: [
          {
            key: "sample.pagination.list",
            source: { type: "repository.read_model", name: "sample.pagination" },
            pagination: { type: "cursor", defaultLimit: 100, maxLimit: 50 }
          }
        ]
      }),
    (error) => error instanceof GovernanceRegistryError && error.code === "governance_pagination_invalid"
  );

  registry.register({
    key: "sample.valid_read_model",
    module: "test",
    readModels: [
      {
        key: "sample.valid_read_model.list",
        source: { type: "repository.read_model", name: "sample.valid" },
        parameters: [{ name: "status", type: "enum", enumValues: ["active", "disabled"] }],
        pagination: { type: "cursor", defaultLimit: 25, maxLimit: 100 },
        result: { type: "list" }
      }
    ]
  });
  assert.ok(registry.get("sample.valid_read_model"));
});

test("modules declare initial governance resources", () => {
  const allResources = [
    ...authGovernanceResources,
    ...oauth2GovernanceResources,
    ...businessGovernanceResources,
    ...storageGovernanceResources
  ];
  const registry = new GovernanceRegistry();
  for (const resource of allResources) {
    registry.register(resource);
  }

  assert.ok(registry.get("auth.user"));
  assert.ok(registry.get("oauth2.connection"));
  assert.ok(registry.get("business.currency"));
  assert.ok(registry.get("storage.object"));

  const ledger = registry.get("business.ledger.transaction");
  assert.equal(ledger?.mutations?.[0]?.type, "readonly");
  assert.equal(ledger?.fields?.idempotencyKey?.update, false);
  assert.deepEqual(ledger?.metrics?.[0]?.source, {
    type: "repository.read_model",
    name: "business.diagnostics.ledgerTransactionsRecent"
  });

  const subscription = registry.get("business.subscription");
  assert.ok(subscription?.transitions?.some((transition) => transition.key === "renew"));
  assert.ok(subscription?.transitions?.some((transition) => transition.key === "cancel_at_period_end"));
  assert.ok(subscription?.transitions?.some((transition) => transition.key === "cancel"));
  assert.equal(subscription?.mutations?.[0]?.type, "readonly");

  const giftCard = registry.get("business.gift_card");
  assert.equal(giftCard?.fields?.code?.read, false);
  assert.equal(giftCard?.fields?.codeHash?.encrypted, true);

  const storageObject = registry.get("storage.object");
  assert.deepEqual(storageObject?.metrics?.[0]?.source, {
    type: "observability.diagnostics",
    provider: "foundry-storage"
  });
});

function readonlyResource(key: string): GovernanceResourceDescriptor {
  return {
    key,
    module: "test",
    mutations: [{ type: "readonly" }]
  };
}
