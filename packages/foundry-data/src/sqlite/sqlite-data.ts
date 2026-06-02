import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import Database, { type Database as SQLiteDatabase } from "better-sqlite3";
import { decodeCursor, encodeCursor } from "../core/cursor.js";
import { DataConstraintError, DataMigrationError, DataNotFoundError, DataValidationError } from "../core/errors.js";
import type { EntityDefinition, EntityFields, EntityInput, EntityRecord } from "../core/entity.js";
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
    nestedTransactions: true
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

  async migrate(entities: EntityDefinition<string, EntityFields>[]): Promise<void> {
    for (const entity of entities) {
      this.applyEntitySchema(entity);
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
        applied_at TEXT NOT NULL
      )
    `);
  }

  private applyEntitySchema(entity: EntityDefinition<string, EntityFields>): void {
    const columns = columnsForEntity(entity);
    const checksum = schemaChecksum(entity);
    const migrationId = `entity:${entity.name}`;
    const existing = this.db
      .prepare("SELECT checksum FROM foundry_data_migrations WHERE id = ?")
      .get(migrationId) as { checksum: string } | undefined;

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
        .prepare("INSERT INTO foundry_data_migrations (id, checksum, applied_at) VALUES (?, ?, ?)")
        .run(migrationId, checksum, new Date().toISOString());
      return;
    }

    if (existing.checksum !== checksum) {
      this.db
        .prepare("UPDATE foundry_data_migrations SET checksum = ?, applied_at = ? WHERE id = ?")
        .run(checksum, new Date().toISOString(), migrationId);
    }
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
    });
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
  query: ListQuery<Record<string, unknown>>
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
    params.push(normalizeLimit(query.limit));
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
