import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DataConstraintError,
  DataValidationError,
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
}
