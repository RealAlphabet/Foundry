import type { Database as SQLiteDatabase } from "better-sqlite3";
import { DataNotFoundError } from "../core/errors.js";
import type { EntityDefinition, EntityFields, EntityInput, EntityRecord } from "../core/entity.js";
import { applyDefaultsAndValidate } from "../core/validation.js";
import type {
  EntityRepository,
  ListQuery,
  PaginatedResult,
  PaginateQuery,
  QueryOrder,
  QueryWhere
} from "../core/types.js";
import { fromSqlValue, toSqlValue } from "./sqlite-codec.js";
import { normalizeSqliteError } from "./sqlite-errors.js";
import { quoteIdentifier } from "./sqlite-identifiers.js";
import {
  buildCursorWhereFromEncoded,
  buildSelectSql,
  buildWhereSql,
  cursorForRecord,
  mergeWhere,
  normalizeLimit,
  normalizeOrderBy
} from "./sqlite-query-builder.js";
import { columnsForEntity, primaryColumnForEntity } from "./sqlite-schema.js";
import { flattenRecord, inflateRow } from "./sqlite-record-codec.js";

export interface SQLiteRepositoryStore {
  readonly db: SQLiteDatabase;
}

export class SQLiteEntityRepository<TEntity extends EntityDefinition<string, EntityFields>>
  implements EntityRepository<TEntity>
{
  constructor(
    private readonly store: SQLiteRepositoryStore,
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
    const columns = columnsForEntity(this.entity);
    const limit = normalizeLimit(query.limit);
    const orderBy = normalizeOrderBy(this.entity, query.orderBy as QueryOrder<Record<string, unknown>>[] | undefined);
    const cursorWhere = query.cursor ? buildCursorWhereFromEncoded(this.entity, orderBy, query.cursor) : null;
    const where = mergeWhere(query.where as QueryWhere<Record<string, unknown>> | undefined, cursorWhere?.where);
    const built = buildSelectSql(
      this.entity,
      columns,
      {
        where,
        orderBy,
        limit: limit + 1
      },
      { internalFetch: true }
    );
    const rows = this.store.db.prepare(built.sql).all(...built.params) as Record<string, unknown>[];
    const items = rows.slice(0, limit).map((row) => inflateRow(this.entity, columns, row) as EntityRecord<TEntity>);
    const lastItem = items.at(-1);
    const nextCursor = rows.length > limit && lastItem ? cursorForRecord(orderBy, lastItem) : null;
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
