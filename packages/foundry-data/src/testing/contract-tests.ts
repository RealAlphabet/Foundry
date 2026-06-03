import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DataConstraintError,
  DataValidationError,
  defineMigration,
  defineMigrations,
  defineEntity,
  field,
  type DataStore
} from "../index.js";

export interface DataContractTestAdapter {
  name: string;
  createStore(): Promise<DataStore> | DataStore;
}

const accountEntity = defineEntity("contract.account", {
  collection: "contract_accounts",
  fields: {
    id: field.id(),
    subject: field.subjectRef().indexed(),
    email: field.text().unique(),
    displayName: field.text().nullable(),
    status: field.enumOf(["active", "disabled"] as const).default("active"),
    credits: field.amount().default("0"),
    flags: field.json<{ onboarding: boolean; tags: string[] }>().default({ onboarding: false, tags: [] }),
    loginCount: field.integer().default(0),
    createdAt: field.datetime()
  },
  indexes: [["subject"], ["status", "createdAt"]]
});

const profileV1Entity = defineEntity("contract.profile.v1", {
  collection: "contract_profiles",
  fields: {
    id: field.id(),
    displayName: field.text(),
    legacyCode: field.text().nullable(),
    createdAt: field.datetime()
  }
});

const profileV2Entity = defineEntity("contract.profile.v2", {
  collection: "contract_profiles",
  fields: {
    id: field.id(),
    fullName: field.text(),
    createdAt: field.datetime()
  }
});

const transformV1Entity = defineEntity("contract.transform.v1", {
  collection: "contract_transforms",
  fields: {
    id: field.id(),
    name: field.text(),
    createdAt: field.datetime()
  }
});

const transformV2Entity = defineEntity("contract.transform.v2", {
  collection: "contract_transforms",
  fields: {
    id: field.id(),
    name: field.text(),
    normalizedName: field.text().nullable(),
    createdAt: field.datetime()
  }
});

export function registerDataRepositoryContractTests(adapter: DataContractTestAdapter): void {
  test(`${adapter.name}: create/find/update/count and defaults`, async () => {
    const store = await adapter.createStore();
    try {
      await store.migrate([accountEntity]);
      const repo = store.repo(accountEntity);
      const created = await repo.create({
        subject: { type: "user", id: "u1" },
        email: "a@example.test",
        displayName: null,
        createdAt: "2026-06-02T10:00:00.000Z"
      });

      assert.equal(created.status, "active");
      assert.equal(created.credits, "0");
      assert.deepEqual(created.flags, { onboarding: false, tags: [] });

      const found = await repo.findById(created.id);
      assert.deepEqual(found, created);

      const updated = await repo.update(created.id, {
        displayName: "Ada",
        loginCount: 3,
        flags: { onboarding: true, tags: ["admin"] }
      });
      assert.equal(updated.displayName, "Ada");
      assert.equal(updated.loginCount, 3);
      assert.deepEqual(updated.flags, { onboarding: true, tags: ["admin"] });
      assert.equal(await repo.count({ subject: { type: "user", id: "u1" } }), 1);
    } finally {
      await store.close?.();
    }
  });

  test(`${adapter.name}: validation and unique constraints`, async () => {
    const store = await adapter.createStore();
    try {
      await store.migrate([accountEntity]);
      const repo = store.repo(accountEntity);

      await assert.rejects(
        () =>
          repo.create({
            subject: { type: "user", id: "u1" },
            email: "a@example.test",
            credits: "01",
            createdAt: "2026-06-02T10:00:00.000Z"
          }),
        DataValidationError
      );

      await repo.create({
        subject: { type: "user", id: "u1" },
        email: "a@example.test",
        createdAt: "2026-06-02T10:00:00.000Z"
      });

      await assert.rejects(
        () =>
          repo.create({
            subject: { type: "user", id: "u2" },
            email: "a@example.test",
            createdAt: "2026-06-02T10:01:00.000Z"
          }),
        DataConstraintError
      );
    } finally {
      await store.close?.();
    }
  });

  test(`${adapter.name}: transactions roll back and nested savepoints work`, async () => {
    const store = await adapter.createStore();
    try {
      await store.migrate([accountEntity]);
      const repo = store.repo(accountEntity);

      await assert.rejects(
        () =>
          store.transaction.run(async (tx) => {
            await tx.repo(accountEntity).create({
              subject: { type: "user", id: "u1" },
              email: "rollback@example.test",
              createdAt: "2026-06-02T10:00:00.000Z"
            });
            throw new Error("rollback");
          }),
        /rollback/
      );
      assert.equal(await repo.count(), 0);

      await store.transaction.run(async (tx) => {
        await tx.repo(accountEntity).create({
          subject: { type: "user", id: "u1" },
          email: "outer@example.test",
          createdAt: "2026-06-02T10:00:00.000Z"
        });
        await assert.rejects(
          () =>
            tx.transaction.run(async (nested) => {
              await nested.repo(accountEntity).create({
                subject: { type: "user", id: "u2" },
                email: "nested@example.test",
                createdAt: "2026-06-02T10:01:00.000Z"
              });
              throw new Error("nested rollback");
            }),
          /nested rollback/
        );
      });

      assert.equal(await repo.count(), 1);
      assert.equal((await repo.list({ where: { email: "outer@example.test" } })).length, 1);
      assert.equal((await repo.list({ where: { email: "nested@example.test" } })).length, 0);
    } finally {
      await store.close?.();
    }
  });

  test(`${adapter.name}: cursor pagination is stable`, async () => {
    const store = await adapter.createStore();
    try {
      await store.migrate([accountEntity]);
      const repo = store.repo(accountEntity);
      for (const index of [1, 2, 3, 4, 5]) {
        await repo.create({
          subject: { type: "user", id: `u${index}` },
          email: `u${index}@example.test`,
          createdAt: `2026-06-02T10:0${index}:00.000Z`
        });
      }

      const firstPage = await repo.paginate({
        orderBy: [{ field: "createdAt", direction: "asc" }],
        limit: 2
      });
      assert.equal(firstPage.items.length, 2);
      assert.ok(firstPage.nextCursor);

      const secondPage = await repo.paginate({
        orderBy: [{ field: "createdAt", direction: "asc" }],
        limit: 2,
        cursor: firstPage.nextCursor ?? undefined
      });
      assert.deepEqual(
        [...firstPage.items, ...secondPage.items].map((item) => item.email),
        ["u1@example.test", "u2@example.test", "u3@example.test", "u4@example.test"]
      );
    } finally {
      await store.close?.();
    }
  });

  test(`${adapter.name}: cursor pagination supports the maximum public page size`, async () => {
    const store = await adapter.createStore();
    try {
      await store.migrate([accountEntity]);
      const repo = store.repo(accountEntity);
      for (let index = 1; index <= 501; index += 1) {
        await repo.create({
          subject: { type: "user", id: `u${index}` },
          email: `max-${String(index).padStart(3, "0")}@example.test`,
          createdAt: `2026-06-02T10:00:00.${String(index).padStart(3, "0")}Z`
        });
      }

      const firstPage = await repo.paginate({
        orderBy: [{ field: "email", direction: "asc" }],
        limit: 500
      });
      assert.equal(firstPage.items.length, 500);
      assert.ok(firstPage.nextCursor);

      const secondPage = await repo.paginate({
        orderBy: [{ field: "email", direction: "asc" }],
        limit: 500,
        cursor: firstPage.nextCursor ?? undefined
      });
      assert.equal(secondPage.items.length, 1);
      assert.equal(secondPage.nextCursor, null);
    } finally {
      await store.close?.();
    }
  });

  test(`${adapter.name}: explicit migrations support dry-run, rename/drop and down`, async () => {
    const store = await adapter.createStore();
    try {
      await store.migrate([profileV1Entity]);
      const created = await store.repo(profileV1Entity).create({
        displayName: "Ada",
        legacyCode: "legacy",
        createdAt: "2026-06-02T10:00:00.000Z"
      });

      const migrations = defineMigrations([
        defineMigration({
          id: "2026_06_02_001_profile_v2",
          description: "Rename displayName to fullName and drop legacyCode",
          async up(ctx) {
            assert.equal(ctx.execution.migrationId, "2026_06_02_001_profile_v2");
            assert.equal(ctx.execution.direction, "up");
            assert.equal(typeof ctx.execution.adapterName, "string");
            await ctx.renameField({ target: profileV1Entity, from: "displayName", to: "fullName" });
            await ctx.dropField({ target: profileV1Entity, field: "legacyCode" });
          },
          async down(ctx) {
            assert.equal(ctx.execution.migrationId, "2026_06_02_001_profile_v2");
            assert.equal(ctx.execution.direction, "down");
            await ctx.renameField({ target: profileV2Entity, from: "fullName", to: "displayName" });
            await ctx.addField({ target: profileV1Entity, field: "legacyCode" });
          }
        })
      ]);

      const dryRunPlan = await store.migrate({ migrations, entities: [profileV2Entity], dryRun: true });
      assert.equal(dryRunPlan.dryRun, true);
      assert.equal(dryRunPlan.steps.some((step) => step.status === "planned"), true);
      assert.equal((await store.repo(profileV1Entity).findById(created.id))?.displayName, "Ada");

      const upPlan = await store.migrate({ migrations, entities: [profileV2Entity] });
      assert.equal(upPlan.steps.find((step) => step.id === migrations[0].id)?.status, "applied");
      assert.equal((await store.repo(profileV2Entity).findById(created.id))?.fullName, "Ada");

      const secondUpPlan = await store.migrate({ migrations, entities: [profileV2Entity] });
      assert.equal(secondUpPlan.steps.find((step) => step.id === migrations[0].id)?.status, "skipped");

      const downPlan = await store.migrate({ migrations, direction: "down", steps: 1 });
      assert.equal(downPlan.steps[0].status, "rolled_back");
      assert.equal((await store.repo(profileV1Entity).findById(created.id))?.displayName, "Ada");
    } finally {
      await store.close?.();
    }
  });

  test(`${adapter.name}: explicit migrations support addField, transformRecords and dropField`, async () => {
    const store = await adapter.createStore();
    try {
      await store.migrate([transformV1Entity]);
      const repo = store.repo(transformV1Entity);
      const created = [];
      for (const name of ["Grace Hopper", "Ada Lovelace", "skip me", "Katherine Johnson", "Margaret Hamilton"]) {
        created.push(
          await repo.create({
            name,
            createdAt: "2026-06-02T10:00:00.000Z"
          })
        );
      }

      const migrations = defineMigrations([
        defineMigration({
          id: "2026_06_02_001_normalize_names",
          async up(ctx) {
            await ctx.addField({ target: transformV2Entity, field: "normalizedName" });
            await ctx.transformRecords(
              transformV2Entity,
              (record) => {
                if (record.name === "skip me") {
                  return null;
                }
                return {
                  normalizedName: record.name.toUpperCase()
                };
              },
              { batchSize: 2 }
            );
          },
          async down(ctx) {
            await ctx.dropField({ target: transformV2Entity, field: "normalizedName" });
          }
        })
      ]);

      await store.migrate({ migrations, entities: [transformV2Entity] });
      const record = await store.repo(transformV2Entity).findById(created[0].id);
      assert.equal(record?.normalizedName, "GRACE HOPPER");
      const skipped = await store.repo(transformV2Entity).findById(created[2].id);
      assert.equal(skipped?.normalizedName, null);
      assert.equal((await store.repo(transformV2Entity).list()).filter((item) => item.normalizedName).length, 4);

      await store.migrate({ migrations, direction: "down", steps: 1 });
      const rolledBack = await store.repo(transformV1Entity).findById(created[0].id);
      assert.equal(rolledBack?.name, "Grace Hopper");
    } finally {
      await store.close?.();
    }
  });

  test(`${adapter.name}: migration context is scoped per explicit migration`, async () => {
    const store = await adapter.createStore();
    try {
      const seen: string[] = [];
      const migrations = defineMigrations([
        defineMigration({
          id: "2026_06_02_001_scope_a",
          async up(ctx) {
            seen.push(`${ctx.execution.direction}:${ctx.execution.migrationId}:${ctx.execution.adapterName}`);
          },
          down() {}
        }),
        defineMigration({
          id: "2026_06_02_002_scope_b",
          async up(ctx) {
            seen.push(`${ctx.execution.direction}:${ctx.execution.migrationId}:${ctx.execution.adapterName}`);
          },
          down() {}
        })
      ]);

      await store.migrate({ migrations });
      assert.equal(seen.length, 2);
      assert.match(seen[0], /^up:2026_06_02_001_scope_a:/);
      assert.match(seen[1], /^up:2026_06_02_002_scope_b:/);
    } finally {
      await store.close?.();
    }
  });
}
