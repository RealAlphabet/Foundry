import { createHash } from "node:crypto";
import type { Database as SQLiteDatabase } from "better-sqlite3";
import { DataValidationError } from "../core/errors.js";
import type { EntityDefinition, EntityFields } from "../core/entity.js";
import { literalDefaultSql, sqliteType } from "./sqlite-codec.js";
import { quoteIdentifier, toSnakeCase } from "./sqlite-identifiers.js";

export interface ColumnDefinition {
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

export function columnsForEntity(entity: EntityDefinition<string, EntityFields>): ColumnDefinition[] {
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

export function createTableSql(entity: EntityDefinition<string, EntityFields>, columns: ColumnDefinition[]): string {
  return `CREATE TABLE IF NOT EXISTS ${quoteIdentifier(entity.collection)} (${columns
    .map((column) => columnSql(column, true))
    .join(", ")})`;
}

export function columnSql(column: ColumnDefinition, includePrimary: boolean): string {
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

export function rebuildColumnSql(column: {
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

export function createIndexSql(entity: EntityDefinition<string, EntityFields>, columns: ColumnDefinition[]): string[] {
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

export function primaryFieldName(entity: EntityDefinition<string, EntityFields>): string {
  const primary = Object.entries(entity.fields).find(([, fieldDefinition]) => fieldDefinition.isPrimary);
  if (!primary) {
    throw new DataValidationError("Entity must define a primary id field", { entity: entity.name });
  }
  return primary[0];
}

export function primaryColumnForEntity(entity: EntityDefinition<string, EntityFields>): ColumnDefinition {
  return columnForPath(columnsForEntity(entity), primaryFieldName(entity));
}

export function columnForPath(columns: ColumnDefinition[], path: string): ColumnDefinition {
  const column = columns.find((candidate) => candidate.path === path);
  if (!column) {
    throw new DataValidationError(`Unknown query field '${path}'`);
  }
  return column;
}

export function columnsForPath(columns: ColumnDefinition[], path: string): ColumnDefinition[] {
  if (columns.some((column) => column.path === path)) {
    return [columnForPath(columns, path)];
  }
  const nested = columns.filter((column) => column.fieldName === path);
  if (nested.length === 0) {
    throw new DataValidationError(`Unknown index field '${path}'`);
  }
  return nested;
}

export function tableExists(db: SQLiteDatabase, tableName: string): boolean {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName);
  return Boolean(row);
}

export function schemaChecksum(entity: EntityDefinition<string, EntityFields>): string {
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

