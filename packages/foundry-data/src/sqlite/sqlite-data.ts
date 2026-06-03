import { AsyncLocalStorage } from "node:async_hooks";
import Database, { type Database as SQLiteDatabase } from "better-sqlite3";
import { DataMigrationError, DataNotFoundError } from "../core/errors.js";
import type { EntityDefinition, EntityFields, EntityInput, EntityRecord } from "../core/entity.js";
import type {
  AdapterRawMigrationContext,
  DataMigrationInput,
  ExplicitMigration,
  FieldMigrationInput,
  MigrationContext,
  MigrationPlan,
  MigrationStepPlan,
  MigrationTarget,
  RenameFieldMigrationInput
} from "../core/migrations.js";
import { applyDefaultsAndValidate } from "../core/validation.js";
import type {
  DataAdapterCapabilities,
  DataStore,
  EntityRepository,
  ListQuery,
  PaginatedResult,
  PaginateQuery,
  QueryOrder,
  QueryWhere
} from "../core/types.js";
import { fromSqlValue, toSqlValue } from "./sqlite-codec.js";
import { normalizeSqliteError } from "./sqlite-errors.js";
import { quoteIdentifier, toSnakeCase } from "./sqlite-identifiers.js";
import {
  assertEntityTarget,
  collectionForTarget,
  existingColumnNames,
  fieldColumnsForTarget,
  normalizeTransformBatchSize,
  selectDownMigrations,
  selectUpMigrations,
  tableRowCount
} from "./sqlite-migration-helpers.js";
import {
  buildCursorWhereFromEncoded,
  buildSelectSql,
  buildWhereSql,
  cursorForRecord,
  mergeWhere,
  normalizeLimit,
  normalizeOrderBy
} from "./sqlite-query-builder.js";
import {
  columnSql,
  columnsForEntity,
  columnsForPath,
  createIndexSql,
  createTableSql,
  primaryColumnForEntity,
  rebuildColumnSql,
  schemaChecksum,
  tableExists,
  type ColumnDefinition
} from "./sqlite-schema.js";
import { flattenRecord, inflateRow } from "./sqlite-record-codec.js";

export interface SQLiteDataOptions {
  path: string;
  pragmas?: Record<string, string | number | boolean>;
}

export interface SQLiteRebuildTableColumn {
  name: string;
  sqlType: string;
  nullable?: boolean;
  primary?: boolean;
  unique?: boolean;
  defaultSql?: string;
}

export interface SQLiteRebuildTableInput {
  table: string;
  columns: SQLiteRebuildTableColumn[];
  selectSql: string;
  indexesSql?: string[];
}

export interface SQLiteRawMigrationAdapter extends AdapterRawMigrationContext {
  readonly adapterName: "sqlite";
  sql(statement: string, params?: readonly unknown[]): Promise<void>;
  query<TRow extends Record<string, unknown> = Record<string, unknown>>(
    statement: string,
    params?: readonly unknown[]
  ): Promise<TRow[]>;
  rebuildTable(input: SQLiteRebuildTableInput): Promise<void>;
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
  readonly transaction = new SQLiteTransactionManager(this);
  private readonly repositories = new Map<string, SQLiteEntityRepository<EntityDefinition<string, EntityFields>>>();
  private readonly txContext = new AsyncLocalStorage<TxContext>();
  private txQueue: Promise<void> = Promise.resolve();

  constructor(options: SQLiteDataOptions | SQLiteDatabase) {
    this.db = "path" in options ? new Database(options.path) : options;
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");

    if ("pragmas" in options && options.pragmas) {
      for (const [name, value] of Object.entries(options.pragmas)) {
        this.db.pragma(`${name} = ${String(value)}`);
      }
    }

    this.ensureMigrationTable();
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
    const normalized = Array.isArray(input) ? { entities: input } : input;
    const direction = normalized.direction ?? "up";
    const dryRun = normalized.dryRun ?? false;

    return this.runInTransaction(async () => {
      if (!dryRun) {
        this.acquireMigrationLock();
      }

      try {
        const steps: MigrationStepPlan[] = [];
        if (direction === "up") {
          steps.push(...(await this.applyExplicitMigrations(normalized.migrations ?? [], normalized, dryRun)));
          for (const entity of normalized.entities ?? []) {
            steps.push(this.applyEntitySchema(entity, dryRun));
          }
        } else {
          steps.push(...(await this.rollbackExplicitMigrations(normalized.migrations ?? [], normalized, dryRun)));
        }

        return { dryRun, direction, steps };
      } finally {
        if (!dryRun) {
          this.releaseMigrationLock();
        }
      }
    });
  }

  migrateSync(entities: EntityDefinition<string, EntityFields>[]): MigrationPlan {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.acquireMigrationLock();
      const steps = entities.map((entity) => this.applyEntitySchema(entity, false));
      this.releaseMigrationLock();
      this.db.exec("COMMIT");
      return { dryRun: false, direction: "up", steps };
    } catch (error) {
      this.releaseMigrationLock();
      this.db.exec("ROLLBACK");
      throw error;
    }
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

  private ensureMigrationTable(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS foundry_data_migrations (
        id TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'entity',
        status TEXT NOT NULL DEFAULT 'applied',
        applied_at TEXT NOT NULL,
        rolled_back_at TEXT,
        batch INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS foundry_data_migration_lock (
        id TEXT PRIMARY KEY,
        locked_at TEXT NOT NULL
      )
    `);

    this.addMigrationColumnIfMissing("kind", "TEXT NOT NULL DEFAULT 'entity'");
    this.addMigrationColumnIfMissing("status", "TEXT NOT NULL DEFAULT 'applied'");
    this.addMigrationColumnIfMissing("rolled_back_at", "TEXT");
    this.addMigrationColumnIfMissing("batch", "INTEGER NOT NULL DEFAULT 0");
  }

  private addMigrationColumnIfMissing(name: string, definition: string): void {
    const columns = new Set(
      (this.db.prepare("PRAGMA table_info(foundry_data_migrations)").all() as Array<{ name: string }>).map(
        (column) => column.name
      )
    );
    if (!columns.has(name)) {
      this.db.exec(`ALTER TABLE foundry_data_migrations ADD COLUMN ${quoteIdentifier(name)} ${definition}`);
    }
  }

  private applyEntitySchema(entity: EntityDefinition<string, EntityFields>, dryRun: boolean): MigrationStepPlan {
    const columns = columnsForEntity(entity);
    const checksum = schemaChecksum(entity);
    const migrationId = `entity:${entity.name}`;
    const existing = this.db
      .prepare("SELECT checksum, status FROM foundry_data_migrations WHERE id = ?")
      .get(migrationId) as { checksum: string; status: string } | undefined;

    const step: MigrationStepPlan = {
      id: migrationId,
      kind: "entity",
      direction: "up",
      status: existing?.checksum === checksum && existing.status === "applied" ? "skipped" : dryRun ? "planned" : "applied",
      checksum
    };

    if (dryRun) {
      return step;
    }

    if (!tableExists(this.db, entity.collection)) {
      this.db.exec(createTableSql(entity, columns));
    } else {
      this.addMissingColumns(entity, columns);
    }

    for (const statement of createIndexSql(entity, columns)) {
      this.db.exec(statement);
    }

    if (!existing) {
      this.db
        .prepare(
          "INSERT INTO foundry_data_migrations (id, checksum, kind, status, applied_at, rolled_back_at, batch) VALUES (?, ?, 'entity', 'applied', ?, NULL, 0)"
        )
        .run(migrationId, checksum, new Date().toISOString());
      return step;
    }

    if (existing.checksum !== checksum || existing.status !== "applied") {
      this.db
        .prepare(
          "UPDATE foundry_data_migrations SET checksum = ?, kind = 'entity', status = 'applied', applied_at = ?, rolled_back_at = NULL WHERE id = ?"
        )
        .run(checksum, new Date().toISOString(), migrationId);
    }

    return step;
  }

  private addMissingColumns(entity: EntityDefinition<string, EntityFields>, columns: ColumnDefinition[]): void {
    const existingColumns = new Set(
      (this.db.prepare(`PRAGMA table_info(${quoteIdentifier(entity.collection)})`).all() as Array<{ name: string }>).map(
        (column) => column.name
      )
    );

    const rowCount = (this.db.prepare(`SELECT COUNT(*) as count FROM ${quoteIdentifier(entity.collection)}`).get() as {
      count: number;
    }).count;

    for (const column of columns) {
      if (existingColumns.has(column.name)) {
        continue;
      }
      if (!column.nullable && column.defaultSql === undefined && rowCount > 0) {
        throw new DataMigrationError("Cannot add a required column without a default to a non-empty table", {
          entity: entity.name,
          column: column.name
        });
      }
      this.db.exec(`ALTER TABLE ${quoteIdentifier(entity.collection)} ADD COLUMN ${columnSql(column, false)}`);
    }
  }

  private async applyExplicitMigrations(
    migrations: readonly ExplicitMigration[],
    input: DataMigrationInput,
    dryRun: boolean
  ): Promise<MigrationStepPlan[]> {
    const selected = selectUpMigrations(migrations, input);
    const batch = this.nextMigrationBatch();
    const steps: MigrationStepPlan[] = [];

    for (const migration of selected) {
      const existing = this.findMigrationRecord(migration.id);

      if (existing?.status === "applied") {
        if (existing.checksum !== migration.checksum) {
          throw new DataMigrationError("Applied migration checksum mismatch", {
            id: migration.id,
            storedChecksum: existing.checksum,
            currentChecksum: migration.checksum
          });
        }
        steps.push({
          id: migration.id,
          kind: "explicit",
          direction: "up",
          status: "skipped",
          checksum: migration.checksum
        });
        continue;
      }

      steps.push({
        id: migration.id,
        kind: "explicit",
        direction: "up",
        status: dryRun ? "planned" : "applied",
        checksum: migration.checksum
      });

      if (dryRun) {
        continue;
      }

      await migration.up(new SQLiteMigrationContext(this, migration.id, "up"));
      this.recordExplicitMigration(migration, batch);
    }

    return steps;
  }

  private async rollbackExplicitMigrations(
    migrations: readonly ExplicitMigration[],
    input: DataMigrationInput,
    dryRun: boolean
  ): Promise<MigrationStepPlan[]> {
    if (input.steps === undefined && input.target === undefined) {
      throw new DataMigrationError("Down migrations require either 'steps' or 'target'");
    }

    const selected = selectDownMigrations(migrations, this.appliedExplicitMigrationIds(), input);
    const steps: MigrationStepPlan[] = [];

    for (const migration of selected) {
      const existing = this.findMigrationRecord(migration.id);
      if (!existing || existing.status !== "applied") {
        steps.push({
          id: migration.id,
          kind: "explicit",
          direction: "down",
          status: "skipped",
          checksum: migration.checksum
        });
        continue;
      }
      if (existing.checksum !== migration.checksum) {
        throw new DataMigrationError("Cannot roll back a migration with a checksum mismatch", {
          id: migration.id,
          storedChecksum: existing.checksum,
          currentChecksum: migration.checksum
        });
      }

      steps.push({
        id: migration.id,
        kind: "explicit",
        direction: "down",
        status: dryRun ? "planned" : "rolled_back",
        checksum: migration.checksum
      });

      if (dryRun) {
        continue;
      }

      await migration.down(new SQLiteMigrationContext(this, migration.id, "down"));
      this.db
        .prepare("UPDATE foundry_data_migrations SET status = 'rolled_back', rolled_back_at = ? WHERE id = ?")
        .run(new Date().toISOString(), migration.id);
    }

    return steps;
  }

  private findMigrationRecord(id: string): { checksum: string; status: string } | null {
    const row = this.db
      .prepare("SELECT checksum, status FROM foundry_data_migrations WHERE id = ?")
      .get(id) as { checksum: string; status: string } | undefined;
    return row ?? null;
  }

  private appliedExplicitMigrationIds(): Set<string> {
    const rows = this.db
      .prepare("SELECT id FROM foundry_data_migrations WHERE kind = 'explicit' AND status = 'applied'")
      .all() as Array<{ id: string }>;
    return new Set(rows.map((row) => row.id));
  }

  private recordExplicitMigration(migration: ExplicitMigration, batch: number): void {
    const existing = this.findMigrationRecord(migration.id);
    if (!existing) {
      this.db
        .prepare(
          "INSERT INTO foundry_data_migrations (id, checksum, kind, status, applied_at, rolled_back_at, batch) VALUES (?, ?, 'explicit', 'applied', ?, NULL, ?)"
        )
        .run(migration.id, migration.checksum, new Date().toISOString(), batch);
      return;
    }

    this.db
      .prepare(
        "UPDATE foundry_data_migrations SET checksum = ?, kind = 'explicit', status = 'applied', applied_at = ?, rolled_back_at = NULL, batch = ? WHERE id = ?"
      )
      .run(migration.checksum, new Date().toISOString(), batch, migration.id);
  }

  private nextMigrationBatch(): number {
    const row = this.db.prepare("SELECT COALESCE(MAX(batch), 0) + 1 as batch FROM foundry_data_migrations").get() as {
      batch: number;
    };
    return row.batch;
  }

  private acquireMigrationLock(): void {
    try {
      this.db
        .prepare("INSERT INTO foundry_data_migration_lock (id, locked_at) VALUES ('global', ?)")
        .run(new Date().toISOString());
    } catch (error) {
      throw new DataMigrationError("Migration lock is already held", {
        cause: error instanceof Error ? error.message : String(error)
      });
    }
  }

  private releaseMigrationLock(): void {
    this.db.prepare("DELETE FROM foundry_data_migration_lock WHERE id = 'global'").run();
  }
}

class SQLiteMigrationContext implements MigrationContext {
  readonly execution: import("../core/migrations.js").MigrationExecutionContext;

  constructor(
    private readonly store: SQLiteDataStore,
    migrationId: string,
    direction: "up" | "down"
  ) {
    this.execution = {
      migrationId,
      direction,
      adapterName: "sqlite",
      capabilities: store.capabilities
    };
  }

  async renameCollection(from: string, to: string): Promise<void> {
    this.store.db.exec(`ALTER TABLE ${quoteIdentifier(from)} RENAME TO ${quoteIdentifier(to)}`);
  }

  async addField(input: FieldMigrationInput): Promise<void> {
    const entity = assertEntityTarget(input.target, "addField");
    const columns = columnsForPath(columnsForEntity(entity), input.field);
    const existingColumns = existingColumnNames(this.store.db, entity.collection);
    const rowCount = tableRowCount(this.store.db, entity.collection);

    for (const column of columns) {
      if (existingColumns.has(column.name)) {
        continue;
      }
      if (!column.nullable && column.defaultSql === undefined && rowCount > 0) {
        throw new DataMigrationError("Cannot add a required field without a default to a non-empty collection", {
          entity: entity.name,
          field: input.field
        });
      }
      this.store.db.exec(`ALTER TABLE ${quoteIdentifier(entity.collection)} ADD COLUMN ${columnSql(column, false)}`);
    }
  }

  async renameField(input: RenameFieldMigrationInput): Promise<void> {
    const table = collectionForTarget(input.target);
    const fromColumns = fieldColumnsForTarget(input.target, input.from);
    const toColumns = fieldColumnsForTarget(input.toTarget ?? input.target, input.to);

    if (fromColumns.length !== toColumns.length) {
      throw new DataMigrationError("Cannot rename fields with incompatible storage shapes", {
        collection: table,
        from: input.from,
        to: input.to
      });
    }

    for (let index = 0; index < fromColumns.length; index++) {
      this.store.db.exec(
        `ALTER TABLE ${quoteIdentifier(table)} RENAME COLUMN ${quoteIdentifier(fromColumns[index])} TO ${quoteIdentifier(
          toColumns[index]
        )}`
      );
    }
  }

  async dropField(input: FieldMigrationInput): Promise<void> {
    const table = collectionForTarget(input.target);
    const columns = fieldColumnsForTarget(input.target, input.field);
    for (const column of columns) {
      this.store.db.exec(`ALTER TABLE ${quoteIdentifier(table)} DROP COLUMN ${quoteIdentifier(column)}`);
    }
  }

  async transformRecords<TEntity extends EntityDefinition<string, EntityFields>>(
    entity: TEntity,
    transform: import("../core/migrations.js").RecordTransform<TEntity>,
    options: import("../core/migrations.js").TransformRecordsOptions = {}
  ): Promise<void> {
    const repository = this.store.repo(entity);
    const batchSize = normalizeTransformBatchSize(options.batchSize);
    let cursor: string | undefined;

    do {
      const page = await repository.paginate({
        orderBy: [{ field: "id", direction: "asc" }],
        limit: batchSize,
        cursor
      });

      for (const record of page.items) {
        const patch = await transform(record);
        if (patch && Object.keys(patch).length > 0) {
          await repository.update(String(record.id), patch);
        }
      }

      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }

  async raw<TAdapter extends AdapterRawMigrationContext, TResult>(
    adapterName: string,
    work: (adapter: TAdapter) => Promise<TResult> | TResult
  ): Promise<TResult> {
    if (adapterName !== "sqlite") {
      throw new DataMigrationError("Raw migration adapter is not available", {
        requested: adapterName,
        available: "sqlite"
      });
    }
    return work(new SQLiteRawMigrationContext(this.store.db, this.execution) as unknown as TAdapter);
  }
}

class SQLiteRawMigrationContext implements SQLiteRawMigrationAdapter {
  readonly adapterName = "sqlite" as const;

  constructor(
    private readonly db: SQLiteDatabase,
    readonly execution: import("../core/migrations.js").MigrationExecutionContext
  ) {}

  async sql(statement: string, params: readonly unknown[] = []): Promise<void> {
    this.db.prepare(statement).run(...params);
  }

  async query<TRow extends Record<string, unknown> = Record<string, unknown>>(
    statement: string,
    params: readonly unknown[] = []
  ): Promise<TRow[]> {
    return this.db.prepare(statement).all(...params) as TRow[];
  }

  async rebuildTable(input: SQLiteRebuildTableInput): Promise<void> {
    const temporaryTable = `${input.table}__foundry_rebuild`;
    const columnsSql = input.columns.map((column) => rebuildColumnSql(column)).join(", ");
    const columnNames = input.columns.map((column) => quoteIdentifier(column.name)).join(", ");

    this.db.exec(`DROP TABLE IF EXISTS ${quoteIdentifier(temporaryTable)}`);
    this.db.exec(`CREATE TABLE ${quoteIdentifier(temporaryTable)} (${columnsSql})`);
    this.db.exec(`INSERT INTO ${quoteIdentifier(temporaryTable)} (${columnNames}) ${input.selectSql}`);
    this.db.exec(`DROP TABLE ${quoteIdentifier(input.table)}`);
    this.db.exec(`ALTER TABLE ${quoteIdentifier(temporaryTable)} RENAME TO ${quoteIdentifier(input.table)}`);

    for (const statement of input.indexesSql ?? []) {
      this.db.exec(statement);
    }
  }
}

class SQLiteTransactionManager {
  constructor(private readonly store: SQLiteDataStore) {}

  run<T>(work: (store: DataStore) => Promise<T> | T): Promise<T> {
    return this.store.runInTransaction(work);
  }
}

class SQLiteEntityRepository<TEntity extends EntityDefinition<string, EntityFields>> implements EntityRepository<TEntity> {
  constructor(
    private readonly store: SQLiteDataStore,
    private readonly entity: TEntity
  ) {}

  async create(input: EntityInput<TEntity>): Promise<EntityRecord<TEntity>> {
    const record = applyDefaultsAndValidate(this.entity, input as Record<string, unknown>);
    const columns = columnsForEntity(this.entity);
    const persisted = flattenRecord(this.entity, record);
    const columnNames = Object.keys(persisted);
    const placeholders = columnNames.map(() => "?").join(", ");
    const sql = `INSERT INTO ${quoteIdentifier(this.entity.collection)} (${columnNames
      .map(quoteIdentifier)
      .join(", ")}) VALUES (${placeholders})`;

    try {
      this.store.db.prepare(sql).run(...columnNames.map((column) => toSqlValue(persisted[column])));
    } catch (error) {
      throw normalizeSqliteError(error, this.entity.name);
    }

    return record as EntityRecord<TEntity>;
  }

  async findById(id: string): Promise<EntityRecord<TEntity> | null> {
    const idColumn = primaryColumnForEntity(this.entity);
    const row = this.store.db
      .prepare(
        `SELECT * FROM ${quoteIdentifier(this.entity.collection)} WHERE ${quoteIdentifier(idColumn.name)} = ? LIMIT 1`
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? (inflateRow(this.entity, columnsForEntity(this.entity), row) as EntityRecord<TEntity>) : null;
  }

  async update(id: string, patch: Partial<EntityInput<TEntity>>): Promise<EntityRecord<TEntity>> {
    const validated = applyDefaultsAndValidate(this.entity, patch as Record<string, unknown>, { partial: true });
    const flattened = flattenRecord(this.entity, validated);
    const entries = Object.entries(flattened);

    if (entries.length === 0) {
      const existing = await this.findById(id);
      if (!existing) {
        throw new DataNotFoundError("Record not found", { entity: this.entity.name, id });
      }
      return existing;
    }

    const idColumn = primaryColumnForEntity(this.entity);
    const assignments = entries.map(([column]) => `${quoteIdentifier(column)} = ?`).join(", ");
    const result = this.store.db
      .prepare(
        `UPDATE ${quoteIdentifier(this.entity.collection)} SET ${assignments} WHERE ${quoteIdentifier(idColumn.name)} = ?`
      )
      .run(...entries.map(([, value]) => toSqlValue(value)), id);

    if (result.changes === 0) {
      throw new DataNotFoundError("Record not found", { entity: this.entity.name, id });
    }

    const updated = await this.findById(id);
    if (!updated) {
      throw new DataNotFoundError("Record not found after update", { entity: this.entity.name, id });
    }
    return updated;
  }

  async delete(id: string): Promise<void> {
    const idColumn = primaryColumnForEntity(this.entity);
    this.store.db
      .prepare(`DELETE FROM ${quoteIdentifier(this.entity.collection)} WHERE ${quoteIdentifier(idColumn.name)} = ?`)
      .run(id);
  }

  async list(query: ListQuery<EntityRecord<TEntity>> = {}): Promise<EntityRecord<TEntity>[]> {
    const columns = columnsForEntity(this.entity);
    const built = buildSelectSql(this.entity, columns, query as ListQuery<Record<string, unknown>>);
    const rows = this.store.db.prepare(built.sql).all(...built.params) as Record<string, unknown>[];
    return rows.map((row) => inflateRow(this.entity, columns, row) as EntityRecord<TEntity>);
  }

  async paginate(query: PaginateQuery<EntityRecord<TEntity>> = {}): Promise<PaginatedResult<EntityRecord<TEntity>>> {
    const limit = normalizeLimit(query.limit);
    const orderBy = normalizeOrderBy(this.entity, query.orderBy as QueryOrder<Record<string, unknown>>[] | undefined);
    const cursorWhere = query.cursor ? buildCursorWhereFromEncoded(this.entity, orderBy, query.cursor) : null;
    const where = mergeWhere(query.where as QueryWhere<Record<string, unknown>> | undefined, cursorWhere?.where);
    const built = buildSelectSql(this.entity, columnsForEntity(this.entity), {
      where,
      orderBy,
      limit: limit + 1
    }, { internalFetch: true });
    const rows = this.store.db.prepare(built.sql).all(...built.params) as Record<string, unknown>[];
    const items = rows
      .slice(0, limit)
      .map((row) => inflateRow(this.entity, columnsForEntity(this.entity), row) as EntityRecord<TEntity>);
    const lastItem = items.at(-1);
    const nextCursor =
      rows.length > limit && lastItem
        ? cursorForRecord(orderBy, lastItem)
        : null;
    return { items, nextCursor };
  }

  async count(where?: QueryWhere<EntityRecord<TEntity>>): Promise<number> {
    const builtWhere = buildWhereSql(
      this.entity,
      columnsForEntity(this.entity),
      where as QueryWhere<Record<string, unknown>> | undefined
    );
    const row = this.store.db
      .prepare(`SELECT COUNT(*) as count FROM ${quoteIdentifier(this.entity.collection)}${builtWhere.sql}`)
      .get(...builtWhere.params) as { count: number };
    return row.count;
  }
}
