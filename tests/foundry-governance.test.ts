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
  assert.equal(ledger?.metrics?.[0]?.source, "repository.readModel.business.diagnostics");

  const subscription = registry.get("business.subscription");
  assert.ok(subscription?.transitions?.some((transition) => transition.key === "renew"));
  assert.ok(subscription?.transitions?.some((transition) => transition.key === "cancel_at_period_end"));
  assert.ok(subscription?.transitions?.some((transition) => transition.key === "cancel"));
  assert.equal(subscription?.mutations?.[0]?.type, "readonly");

  const giftCard = registry.get("business.gift_card");
  assert.equal(giftCard?.fields?.code?.read, false);
  assert.equal(giftCard?.fields?.codeHash?.encrypted, true);

  const storageObject = registry.get("storage.object");
  assert.equal(storageObject?.metrics?.[0]?.source, "observability.diagnostics.foundry-storage");
});

function readonlyResource(key: string): GovernanceResourceDescriptor {
  return {
    key,
    module: "test",
    mutations: [{ type: "readonly" }]
  };
}
