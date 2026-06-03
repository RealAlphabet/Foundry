import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import Database, { type Database as SQLiteDatabase } from "better-sqlite3";
import { decodeCursor, encodeCursor } from "../core/cursor.js";
import { DataConstraintError, DataMigrationError, DataNotFoundError, DataValidationError } from "../core/errors.js";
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
    const cursorWhere = query.cursor ? buildCursorWhere(this.entity, orderBy, decodeCursor(query.cursor).values) : null;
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
        ? encodeCursor(orderBy.map((order) => valueAtPath(lastItem, order.field)))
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

interface ColumnDefinition {
  name: string;
  fieldName: string;
  path: string;
  kind: string;
  sqlType: string;
  nullable: boolean;
  primary: boolean;
  unique: boolean;
  indexed: boolean;
  defaultSql?: string;
}

function columnsForEntity(entity: EntityDefinition<string, EntityFields>): ColumnDefinition[] {
  const columns: ColumnDefinition[] = [];
  for (const [fieldName, fieldDefinition] of Object.entries(entity.fields)) {
    if (fieldDefinition.kind === "subjectRef") {
      columns.push({
        name: `${toSnakeCase(fieldName)}_type`,
        fieldName,
        path: `${fieldName}.type`,
        kind: "subjectRef.type",
        sqlType: "TEXT",
        nullable: fieldDefinition.isNullable,
        primary: false,
        unique: false,
        indexed: fieldDefinition.isIndexed,
        defaultSql: undefined
      });
      columns.push({
        name: `${toSnakeCase(fieldName)}_id`,
        fieldName,
        path: `${fieldName}.id`,
        kind: "subjectRef.id",
        sqlType: "TEXT",
        nullable: fieldDefinition.isNullable,
        primary: false,
        unique: false,
        indexed: fieldDefinition.isIndexed,
        defaultSql: undefined
      });
      continue;
    }

    columns.push({
      name: toSnakeCase(fieldName),
      fieldName,
      path: fieldName,
      kind: fieldDefinition.kind,
      sqlType: sqliteType(fieldDefinition.kind),
      nullable: fieldDefinition.isNullable,
      primary: fieldDefinition.isPrimary,
      unique: fieldDefinition.isUnique,
      indexed: fieldDefinition.isIndexed,
      defaultSql: literalDefaultSql(fieldDefinition.defaultValue)
    });
  }
  return columns;
}

function assertEntityTarget(target: MigrationTarget, operation: string): EntityDefinition<string, EntityFields> {
  if (typeof target === "string") {
    throw new DataMigrationError(`${operation} requires an entity target so the adapter can inspect field metadata`, {
      target
    });
  }
  return target;
}

function collectionForTarget(target: MigrationTarget): string {
  return typeof target === "string" ? target : target.collection;
}

function fieldColumnsForTarget(target: MigrationTarget, fieldName: string): string[] {
  if (typeof target === "string") {
    return [toSnakeCase(fieldName)];
  }

  const columns = columnsForEntity(target);
  try {
    return columnsForPath(columns, fieldName).map((column) => column.name);
  } catch {
    return [toSnakeCase(fieldName)];
  }
}

function existingColumnNames(db: SQLiteDatabase, tableName: string): Set<string> {
  return new Set(
    (db.prepare(`PRAGMA table_info(${quoteIdentifier(tableName)})`).all() as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
}

function tableRowCount(db: SQLiteDatabase, tableName: string): number {
  return (db.prepare(`SELECT COUNT(*) as count FROM ${quoteIdentifier(tableName)}`).get() as { count: number }).count;
}

function createTableSql(entity: EntityDefinition<string, EntityFields>, columns: ColumnDefinition[]): string {
  return `CREATE TABLE IF NOT EXISTS ${quoteIdentifier(entity.collection)} (${columns
    .map((column) => columnSql(column, true))
    .join(", ")})`;
}

function columnSql(column: ColumnDefinition, includePrimary: boolean): string {
  const parts = [quoteIdentifier(column.name), column.sqlType];
  if (includePrimary && column.primary) {
    parts.push("PRIMARY KEY");
  }
  if (!column.nullable && !column.primary) {
    parts.push("NOT NULL");
  }
  if (column.unique && !column.primary) {
    parts.push("UNIQUE");
  }
  if (column.defaultSql !== undefined && !column.primary) {
    parts.push(`DEFAULT ${column.defaultSql}`);
  }
  return parts.join(" ");
}

function rebuildColumnSql(column: {
  name: string;
  sqlType: string;
  nullable?: boolean;
  primary?: boolean;
  unique?: boolean;
  defaultSql?: string;
}): string {
  const parts = [quoteIdentifier(column.name), column.sqlType];
  if (column.primary) {
    parts.push("PRIMARY KEY");
  }
  if (!column.nullable && !column.primary) {
    parts.push("NOT NULL");
  }
  if (column.unique && !column.primary) {
    parts.push("UNIQUE");
  }
  if (column.defaultSql !== undefined && !column.primary) {
    parts.push(`DEFAULT ${column.defaultSql}`);
  }
  return parts.join(" ");
}

function createIndexSql(entity: EntityDefinition<string, EntityFields>, columns: ColumnDefinition[]): string[] {
  const statements: string[] = [];
  for (const column of columns) {
    if (!column.indexed || column.primary || column.unique) {
      continue;
    }
    statements.push(
      `CREATE INDEX IF NOT EXISTS ${quoteIdentifier(
        `${entity.collection}_${column.name}_idx`
      )} ON ${quoteIdentifier(entity.collection)} (${quoteIdentifier(column.name)})`
    );
  }

  for (const fields of entity.indexes) {
    const indexColumns = fields.flatMap((fieldName) => columnsForPath(columns, fieldName).map((column) => column.name));
    statements.push(
      `CREATE INDEX IF NOT EXISTS ${quoteIdentifier(
        `${entity.collection}_${indexColumns.join("_")}_idx`
      )} ON ${quoteIdentifier(entity.collection)} (${indexColumns.map(quoteIdentifier).join(", ")})`
    );
  }

  return statements;
}

function selectUpMigrations(migrations: readonly ExplicitMigration[], input: DataMigrationInput): readonly ExplicitMigration[] {
  let selected = migrations;

  if (input.target) {
    const targetIndex = migrations.findIndex((migration) => migration.id === input.target);
    if (targetIndex === -1) {
      throw new DataMigrationError("Migration target not found", { target: input.target });
    }
    selected = migrations.slice(0, targetIndex + 1);
  }

  if (input.steps !== undefined) {
    selected = selected.slice(0, input.steps);
  }

  return selected;
}

function selectDownMigrations(
  migrations: readonly ExplicitMigration[],
  appliedIds: Set<string>,
  input: DataMigrationInput
): readonly ExplicitMigration[] {
  let selected = migrations.filter((migration) => appliedIds.has(migration.id)).reverse();

  if (input.target) {
    const targetIndex = selected.findIndex((migration) => migration.id === input.target);
    if (targetIndex === -1) {
      throw new DataMigrationError("Rollback target not found or not applied", { target: input.target });
    }
    selected = selected.slice(0, targetIndex + 1);
  }

  if (input.steps !== undefined) {
    selected = selected.slice(0, input.steps);
  }

  return selected;
}

function flattenRecord(entity: EntityDefinition<string, EntityFields>, record: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [fieldName, fieldDefinition] of Object.entries(entity.fields)) {
    if (!(fieldName in record)) {
      continue;
    }
    const value = record[fieldName];
    if (fieldDefinition.kind === "subjectRef") {
      if (value === null) {
        output[`${toSnakeCase(fieldName)}_type`] = null;
        output[`${toSnakeCase(fieldName)}_id`] = null;
      } else {
        const subject = value as { type: string; id: string };
        output[`${toSnakeCase(fieldName)}_type`] = subject.type;
        output[`${toSnakeCase(fieldName)}_id`] = subject.id;
      }
      continue;
    }
    output[toSnakeCase(fieldName)] = value;
  }
  return output;
}

function inflateRow(
  entity: EntityDefinition<string, EntityFields>,
  columns: ColumnDefinition[],
  row: Record<string, unknown>
): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [fieldName, fieldDefinition] of Object.entries(entity.fields)) {
    if (fieldDefinition.kind === "subjectRef") {
      const type = row[`${toSnakeCase(fieldName)}_type`];
      const id = row[`${toSnakeCase(fieldName)}_id`];
      output[fieldName] = type === null || id === null ? null : { type, id };
      continue;
    }
    const column = columns.find((candidate) => candidate.fieldName === fieldName);
    if (!column) {
      continue;
    }
    output[fieldName] = fromSqlValue(fieldDefinition.kind, row[column.name]);
  }
  return output;
}

function buildSelectSql(
  entity: EntityDefinition<string, EntityFields>,
  columns: ColumnDefinition[],
  query: ListQuery<Record<string, unknown>>,
  options: { internalFetch?: boolean } = {}
): { sql: string; params: unknown[] } {
  const where = buildWhereSql(entity, columns, query.where);
  const orderBy = query.orderBy?.length ? query.orderBy : [];
  const orderSql = orderBy.length
    ? ` ORDER BY ${orderBy
        .map((order) => `${quoteIdentifier(columnForPath(columns, order.field).name)} ${order.direction === "desc" ? "DESC" : "ASC"}`)
        .join(", ")}`
    : "";
  const limitSql = query.limit !== undefined ? " LIMIT ?" : "";
  const offsetSql = query.offset !== undefined ? " OFFSET ?" : "";
  const params = [...where.params];
  if (query.limit !== undefined) {
    params.push(options.internalFetch ? normalizeInternalFetchLimit(query.limit) : normalizeLimit(query.limit));
  }
  if (query.offset !== undefined) {
    params.push(query.offset);
  }
  return {
    sql: `SELECT * FROM ${quoteIdentifier(entity.collection)}${where.sql}${orderSql}${limitSql}${offsetSql}`,
    params
  };
}

function buildWhereSql(
  entity: EntityDefinition<string, EntityFields>,
  columns: ColumnDefinition[],
  where?: QueryWhere<Record<string, unknown>>
): { sql: string; params: unknown[] } {
  if (!where || Object.keys(where).length === 0) {
    return { sql: "", params: [] };
  }

  const clauses: string[] = [];
  const params: unknown[] = [];

  for (const [fieldPath, rawCondition] of Object.entries(where)) {
    if (fieldPath === "$and" && Array.isArray(rawCondition)) {
      const built = rawCondition.map((condition) => buildWhereSql(entity, columns, condition as QueryWhere<Record<string, unknown>>));
      clauses.push(`(${built.map((part) => part.sql.replace(/^ WHERE /, "")).join(" AND ")})`);
      params.push(...built.flatMap((part) => part.params));
      continue;
    }
    if (fieldPath === "$or" && Array.isArray(rawCondition)) {
      const built = rawCondition.map((condition) => buildWhereSql(entity, columns, condition as QueryWhere<Record<string, unknown>>));
      clauses.push(`(${built.map((part) => part.sql.replace(/^ WHERE /, "")).join(" OR ")})`);
      params.push(...built.flatMap((part) => part.params));
      continue;
    }

    const nestedColumns = columns.filter((column) => column.fieldName === fieldPath);
    if (
      nestedColumns.length > 1 &&
      typeof rawCondition === "object" &&
      rawCondition !== null &&
      !Array.isArray(rawCondition) &&
      "type" in rawCondition &&
      "id" in rawCondition
    ) {
      clauses.push(`${quoteIdentifier(columnForPath(columns, `${fieldPath}.type`).name)} = ?`);
      clauses.push(`${quoteIdentifier(columnForPath(columns, `${fieldPath}.id`).name)} = ?`);
      params.push((rawCondition as { type: unknown }).type, (rawCondition as { id: unknown }).id);
      continue;
    }

    const column = columnForPath(columns, fieldPath);
    const condition =
      isOperatorCondition(rawCondition) && !(rawCondition && "type" in rawCondition && "id" in rawCondition)
        ? rawCondition
        : { eq: rawCondition };

    for (const [operator, value] of Object.entries(condition)) {
      switch (operator) {
        case "eq":
          clauses.push(`${quoteIdentifier(column.name)} = ?`);
          params.push(toSqlValue(value));
          break;
        case "ne":
          clauses.push(`${quoteIdentifier(column.name)} != ?`);
          params.push(toSqlValue(value));
          break;
        case "in":
          if (!Array.isArray(value) || value.length === 0) {
            clauses.push("1 = 0");
            break;
          }
          clauses.push(`${quoteIdentifier(column.name)} IN (${value.map(() => "?").join(", ")})`);
          params.push(...value.map(toSqlValue));
          break;
        case "gt":
        case "gte":
        case "lt":
        case "lte":
          clauses.push(`${quoteIdentifier(column.name)} ${operatorSql(operator)} ?`);
          params.push(toSqlValue(value));
          break;
        case "isNull":
          clauses.push(`${quoteIdentifier(column.name)} IS ${value ? "" : "NOT "}NULL`);
          break;
        default:
          throw new DataValidationError(`Unsupported query operator '${operator}'`, {
            entity: entity.name,
            field: fieldPath
          });
      }
    }
  }

  return { sql: ` WHERE ${clauses.join(" AND ")}`, params };
}

function buildCursorWhere(
  entity: EntityDefinition<string, EntityFields>,
  orderBy: QueryOrder<Record<string, unknown>>[],
  values: unknown[]
): { where: QueryWhere<Record<string, unknown>> } {
  if (values.length !== orderBy.length) {
    throw new DataValidationError("Cursor does not match pagination order", { entity: entity.name });
  }

  const orConditions = orderBy.map((order, index) => {
    const direction = order.direction === "desc" ? "desc" : "asc";
    const condition: QueryWhere<Record<string, unknown>> = {};
    for (let previous = 0; previous < index; previous++) {
      condition[orderBy[previous].field] = values[previous];
    }
    condition[order.field] = direction === "desc" ? { lt: values[index] } : { gt: values[index] };
    return condition;
  });

  return { where: { $or: orConditions } };
}

function mergeWhere(
  left?: QueryWhere<Record<string, unknown>>,
  right?: QueryWhere<Record<string, unknown>>
): QueryWhere<Record<string, unknown>> | undefined {
  if (!left) {
    return right;
  }
  if (!right) {
    return left;
  }
  return { $and: [left, right] };
}

function normalizeOrderBy(
  entity: EntityDefinition<string, EntityFields>,
  orderBy?: QueryOrder<Record<string, unknown>>[]
): QueryOrder<Record<string, unknown>>[] {
  const normalized = orderBy?.length ? [...orderBy] : defaultOrderBy(entity);
  const idField = primaryFieldName(entity);
  if (!normalized.some((order) => order.field === idField)) {
    normalized.push({ field: idField, direction: normalized.at(-1)?.direction ?? "asc" });
  }
  return normalized;
}

function defaultOrderBy(entity: EntityDefinition<string, EntityFields>): QueryOrder<Record<string, unknown>>[] {
  if ("createdAt" in entity.fields) {
    return [{ field: "createdAt", direction: "desc" }, { field: primaryFieldName(entity), direction: "desc" }];
  }
  return [{ field: primaryFieldName(entity), direction: "asc" }];
}

function normalizeLimit(limit = 50): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new DataValidationError("Query limit must be an integer between 1 and 500");
  }
  return limit;
}

function normalizeInternalFetchLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > 501) {
    throw new DataValidationError("Internal query fetch limit must be an integer between 1 and 501");
  }
  return limit;
}

function normalizeTransformBatchSize(batchSize = 500): number {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 5000) {
    throw new DataValidationError("Transform batchSize must be an integer between 1 and 5000");
  }
  return batchSize;
}

function primaryFieldName(entity: EntityDefinition<string, EntityFields>): string {
  const primary = Object.entries(entity.fields).find(([, fieldDefinition]) => fieldDefinition.isPrimary);
  if (!primary) {
    throw new DataValidationError("Entity must define a primary id field", { entity: entity.name });
  }
  return primary[0];
}

function primaryColumnForEntity(entity: EntityDefinition<string, EntityFields>): ColumnDefinition {
  return columnForPath(columnsForEntity(entity), primaryFieldName(entity));
}

function columnForPath(columns: ColumnDefinition[], path: string): ColumnDefinition {
  const column = columns.find((candidate) => candidate.path === path);
  if (!column) {
    throw new DataValidationError(`Unknown query field '${path}'`);
  }
  return column;
}

function columnsForPath(columns: ColumnDefinition[], path: string): ColumnDefinition[] {
  if (columns.some((column) => column.path === path)) {
    return [columnForPath(columns, path)];
  }
  const nested = columns.filter((column) => column.fieldName === path);
  if (nested.length === 0) {
    throw new DataValidationError(`Unknown index field '${path}'`);
  }
  return nested;
}

function valueAtPath(record: Record<string, unknown>, path: string): unknown {
  if (!path.includes(".")) {
    return record[path];
  }
  return path.split(".").reduce<unknown>((value, part) => {
    if (typeof value !== "object" || value === null) {
      return undefined;
    }
    return (value as Record<string, unknown>)[part];
  }, record);
}

function tableExists(db: SQLiteDatabase, tableName: string): boolean {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName);
  return Boolean(row);
}

function sqliteType(kind: string): string {
  switch (kind) {
    case "integer":
    case "boolean":
      return "INTEGER";
    case "json":
    case "id":
    case "text":
    case "datetime":
    case "enum":
    case "amount":
    case "encryptedText":
      return "TEXT";
    default:
      return "TEXT";
  }
}

function literalDefaultSql(value: unknown): string | undefined {
  if (value === undefined || typeof value === "function") {
    return undefined;
  }
  if (value === null) {
    return "NULL";
  }
  if (typeof value === "boolean") {
    return value ? "1" : "0";
  }
  if (typeof value === "number") {
    return String(value);
  }
  if (typeof value === "string") {
    return `'${value.replaceAll("'", "''")}'`;
  }
  return `'${JSON.stringify(value).replaceAll("'", "''")}'`;
}

function toSqlValue(value: unknown): unknown {
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (typeof value === "object" && value !== null) {
    return JSON.stringify(value);
  }
  return value;
}

function fromSqlValue(kind: string, value: unknown): unknown {
  if (value === null) {
    return null;
  }
  if (kind === "boolean") {
    return value === 1;
  }
  if (kind === "json") {
    return JSON.parse(String(value));
  }
  return value;
}

function isOperatorCondition(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return ["eq", "ne", "in", "gt", "gte", "lt", "lte", "isNull"].some((operator) => operator in value);
}

function operatorSql(operator: string): string {
  switch (operator) {
    case "gt":
      return ">";
    case "gte":
      return ">=";
    case "lt":
      return "<";
    case "lte":
      return "<=";
    default:
      throw new DataValidationError(`Unsupported comparison operator '${operator}'`);
  }
}

function schemaChecksum(entity: EntityDefinition<string, EntityFields>): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        name: entity.name,
        collection: entity.collection,
        fields: Object.entries(entity.fields).map(([name, fieldDefinition]) => ({
          name,
          kind: fieldDefinition.kind,
          nullable: fieldDefinition.isNullable,
          indexed: fieldDefinition.isIndexed,
          unique: fieldDefinition.isUnique,
          primary: fieldDefinition.isPrimary,
          enumValues: fieldDefinition.enumValues
        })),
        indexes: entity.indexes
      })
    )
    .digest("hex");
}

function quoteIdentifier(identifier: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(identifier)) {
    throw new DataValidationError(`Invalid SQL identifier '${identifier}'`);
  }
  return `"${identifier}"`;
}

function toSnakeCase(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function normalizeSqliteError(error: unknown, entity: string): Error {
  if (error instanceof Error && error.message.includes("UNIQUE constraint failed")) {
    return new DataConstraintError("Unique constraint failed", { entity, cause: error.message });
  }
  return error instanceof Error ? error : new Error(String(error));
}
