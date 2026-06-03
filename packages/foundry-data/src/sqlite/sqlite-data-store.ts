import { AsyncLocalStorage } from "node:async_hooks";
import Database, { type Database as SQLiteDatabase } from "better-sqlite3";
import type { EntityDefinition, EntityFields } from "../core/entity.js";
import type { DataMigrationInput, MigrationPlan } from "../core/migrations.js";
import type { DataAdapterCapabilities, DataStore, EntityRepository } from "../core/types.js";
import { SQLiteEntityRepository } from "./sqlite-entity-repository.js";
import type { SQLiteRepositoryObservability } from "./sqlite-entity-repository.js";
import { SQLiteMigrationRunner } from "./sqlite-migration-runner.js";
import { SQLiteTransactionManager } from "./sqlite-transaction-manager.js";

export interface SQLiteDataOptions {
  path: string;
  pragmas?: Record<string, string | number | boolean>;
  observability?: SQLiteRepositoryObservability;
}

interface TxContext {
  depth: number;
}

export class SQLiteDataStore implements DataStore {
  readonly capabilities: DataAdapterCapabilities = {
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
  };

  readonly db: SQLiteDatabase;
  readonly observability?: SQLiteRepositoryObservability;
  readonly transaction = new SQLiteTransactionManager(this);
  private readonly migrations = new SQLiteMigrationRunner(this);
  private readonly repositories = new Map<string, SQLiteEntityRepository<EntityDefinition<string, EntityFields>>>();
  private readonly txContext = new AsyncLocalStorage<TxContext>();
  private txQueue: Promise<void> = Promise.resolve();

  constructor(options: SQLiteDataOptions | SQLiteDatabase) {
    this.db = "path" in options ? new Database(options.path) : options;
    this.observability = "path" in options ? options.observability : undefined;
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");

    if ("pragmas" in options && options.pragmas) {
      for (const [name, value] of Object.entries(options.pragmas)) {
        this.db.pragma(`${name} = ${String(value)}`);
      }
    }

    this.migrations.ensureMigrationTable();
  }

  repo<TEntity extends EntityDefinition<string, EntityFields>>(entity: TEntity): EntityRepository<TEntity> {
    const existing = this.repositories.get(entity.name);
    if (existing) {
      return existing as SQLiteEntityRepository<TEntity>;
    }

    const repository = new SQLiteEntityRepository(this, entity);
    this.repositories.set(entity.name, repository as SQLiteEntityRepository<EntityDefinition<string, EntityFields>>);
    return repository;
  }

  async migrate(entities: EntityDefinition<string, EntityFields>[]): Promise<MigrationPlan>;
  async migrate(input: DataMigrationInput): Promise<MigrationPlan>;
  async migrate(input: EntityDefinition<string, EntityFields>[] | DataMigrationInput): Promise<MigrationPlan> {
    return this.migrations.migrate(input as DataMigrationInput);
  }

  migrateSync(entities: EntityDefinition<string, EntityFields>[]): MigrationPlan {
    return this.migrations.migrateSync(entities);
  }

  close(): void {
    this.db.close();
  }

  async runInTransaction<T>(work: (store: DataStore) => Promise<T> | T): Promise<T> {
    const current = this.txContext.getStore();
    if (current) {
      return this.runSavepoint(current, work);
    }

    return this.withExclusiveTransaction(async () => {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const result = await this.txContext.run({ depth: 0 }, () => work(this));
        this.db.exec("COMMIT");
        return result;
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    });
  }

  private async runSavepoint<T>(context: TxContext, work: (store: DataStore) => Promise<T> | T): Promise<T> {
    const savepoint = `foundry_sp_${context.depth++}`;
    this.db.exec(`SAVEPOINT ${savepoint}`);
    try {
      const result = await work(this);
      this.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      this.db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      this.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      throw error;
    }
  }

  private async withExclusiveTransaction<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.txQueue;
    let release!: () => void;
    this.txQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await work();
    } finally {
      release();
    }
  }
}
