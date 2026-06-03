import {
  DataMigrationError,
  defineEntity,
  defineMigration,
  defineMigrations,
  field,
  registerDataRepositoryContractTests,
  SQLiteDataStore,
  type SQLiteRawMigrationAdapter
} from "foundry-data";
import assert from "node:assert/strict";
import { test } from "node:test";

registerDataRepositoryContractTests({
  name: "SQLiteDataStore",
  createStore() {
    return new SQLiteDataStore({ path: ":memory:" });
  }
});

test("SQLiteDataStore: declares production data capabilities explicitly", () => {
  const store = new SQLiteDataStore({ path: ":memory:" });
  try {
    assert.deepEqual(store.capabilities, {
      transactions: "full",
      uniqueIndexes: true,
      json: true,
      cursorPagination: true,
      migrations: true,
      nestedTransactions: true,
      renameCollection: true,
      addField: true,
      renameField: true,
      dropField: true,
      transformRecords: true,
      rawMigrations: true
    });
  } finally {
    store.close();
  }
});

test("SQLiteDataStore: raw sqlite migration adapter receives the scoped execution context", async () => {
  const store = new SQLiteDataStore({ path: ":memory:" });
  try {
    const seen: string[] = [];
    const migrations = defineMigrations([
      defineMigration({
        id: "2026_06_02_001_sqlite_raw_scope",
        async up(ctx) {
          await ctx.raw<SQLiteRawMigrationAdapter, void>("sqlite", async (sqlite) => {
            seen.push(`${sqlite.execution.direction}:${sqlite.execution.migrationId}:${sqlite.adapterName}`);
          });
        },
        down() {}
      })
    ]);

    await store.migrate({ migrations });
    assert.deepEqual(seen, ["up:2026_06_02_001_sqlite_raw_scope:sqlite"]);
  } finally {
    store.close();
  }
});

const dryRunEntity = defineEntity("sqlite.dry_run", {
  collection: "foundry_dry_run_records",
  fields: {
    id: field.id(),
    name: field.text()
  }
});

test("SQLiteDataStore: migrate dry-run does not mutate schema or migration records", async () => {
  const store = new SQLiteDataStore({ path: ":memory:" });
  try {
    const plan = await store.migrate({ entities: [dryRunEntity], dryRun: true });
    assert.equal(plan.dryRun, true);
    assert.equal(plan.steps[0]?.status, "planned");

    const table = store.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(dryRunEntity.collection);
    assert.equal(table, undefined);

    const migration = store.db
      .prepare("SELECT id FROM foundry_data_migrations WHERE id = ?")
      .get(`entity:${dryRunEntity.name}`);
    assert.equal(migration, undefined);
  } finally {
    store.close();
  }
});

test("SQLiteDataStore: explicit migration checksum mismatch is rejected", async () => {
  const store = new SQLiteDataStore({ path: ":memory:" });
  try {
    const first = defineMigration({
      id: "2026_06_04_001_checksum_guard",
      up() {},
      down() {}
    });
    await store.migrate({ migrations: [first] });

    const changed = {
      ...first,
      checksum: "changed-checksum"
    };

    await assert.rejects(() => store.migrate({ migrations: [changed] }), DataMigrationError);
  } finally {
    store.close();
  }
});

test("SQLiteDataStore: migration lock prevents concurrent migration runners", async () => {
  const store = new SQLiteDataStore({ path: ":memory:" });
  try {
    store.db
      .prepare("INSERT INTO foundry_data_migration_lock (id, locked_at) VALUES ('global', ?)")
      .run(new Date().toISOString());

    await assert.rejects(() => store.migrate([dryRunEntity]), DataMigrationError);
  } finally {
    store.close();
  }
});

test("SQLiteDataStore: repository operations can emit optional observability metrics", async () => {
  const points: Array<{ name: string; value: number; tags?: Record<string, unknown> }> = [];
  const store = new SQLiteDataStore({
    path: ":memory:",
    observability: {
      metrics: {
        increment(name, value = 1, tags) {
          points.push({ name, value, tags });
        },
        observe(name, value, tags) {
          points.push({ name, value, tags });
        }
      }
    }
  });
  try {
    await store.migrate([dryRunEntity]);
    const repo = store.repo(dryRunEntity);
    const created = await repo.create({ name: "observed" });
    await repo.findById(created.id);
    await repo.count();

    assert.ok(points.some((point) => point.name === "foundry.data.repository.operation"));
    assert.ok(points.some((point) => point.name === "foundry.data.repository.duration_ms"));
    assert.ok(points.some((point) => point.tags?.entity === dryRunEntity.name && point.tags.operation === "create"));
  } finally {
    store.close();
  }
});
