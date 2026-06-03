import type { Database as SQLiteDatabase } from "better-sqlite3";
import { DataMigrationError } from "../core/errors.js";
import type { EntityDefinition, EntityFields } from "../core/entity.js";
import type {
  AdapterRawMigrationContext,
  FieldMigrationInput,
  MigrationContext,
  MigrationExecutionContext,
  RecordTransform,
  RenameFieldMigrationInput,
  TransformRecordsOptions
} from "../core/migrations.js";
import type { DataAdapterCapabilities, DataStore } from "../core/types.js";
import { quoteIdentifier } from "./sqlite-identifiers.js";
import {
  assertEntityTarget,
  collectionForTarget,
  existingColumnNames,
  fieldColumnsForTarget,
  normalizeTransformBatchSize,
  tableRowCount
} from "./sqlite-migration-helpers.js";
import { columnSql, columnsForEntity, columnsForPath, rebuildColumnSql } from "./sqlite-schema.js";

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

export interface SQLiteMigrationStore extends DataStore {
  readonly db: SQLiteDatabase;
  readonly capabilities: DataAdapterCapabilities;
  runInTransaction<T>(work: (store: DataStore) => Promise<T> | T): Promise<T>;
}

export class SQLiteMigrationContext implements MigrationContext {
  readonly execution: MigrationExecutionContext;

  constructor(
    private readonly store: SQLiteMigrationStore,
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
    transform: RecordTransform<TEntity>,
    options: TransformRecordsOptions = {}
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

export class SQLiteRawMigrationContext implements SQLiteRawMigrationAdapter {
  readonly adapterName = "sqlite" as const;

  constructor(
    private readonly db: SQLiteDatabase,
    readonly execution: MigrationExecutionContext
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
