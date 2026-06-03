import {
  defineMigration,
  defineMigrations,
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
