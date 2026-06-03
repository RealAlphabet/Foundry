import type { Database as SQLiteDatabase } from "better-sqlite3";
import { DataMigrationError, DataValidationError } from "../core/errors.js";
import type { EntityDefinition, EntityFields } from "../core/entity.js";
import type { DataMigrationInput, ExplicitMigration, MigrationTarget } from "../core/migrations.js";
import { quoteIdentifier, toSnakeCase } from "./sqlite-identifiers.js";
import { columnsForEntity, columnsForPath } from "./sqlite-schema.js";

export function assertEntityTarget(target: MigrationTarget, operation: string): EntityDefinition<string, EntityFields> {
  if (typeof target === "string") {
    throw new DataMigrationError(`${operation} requires an entity target so the adapter can inspect field metadata`, {
      target
    });
  }
  return target;
}

export function collectionForTarget(target: MigrationTarget): string {
  return typeof target === "string" ? target : target.collection;
}

export function fieldColumnsForTarget(target: MigrationTarget, fieldName: string): string[] {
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

export function existingColumnNames(db: SQLiteDatabase, tableName: string): Set<string> {
  return new Set(
    (db.prepare(`PRAGMA table_info(${quoteIdentifier(tableName)})`).all() as Array<{ name: string }>).map(
      (column) => column.name
    )
  );
}

export function tableRowCount(db: SQLiteDatabase, tableName: string): number {
  return (db.prepare(`SELECT COUNT(*) as count FROM ${quoteIdentifier(tableName)}`).get() as { count: number }).count;
}

export function selectUpMigrations(migrations: readonly ExplicitMigration[], input: DataMigrationInput): readonly ExplicitMigration[] {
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

export function selectDownMigrations(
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

export function normalizeTransformBatchSize(batchSize = 500): number {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 5000) {
    throw new DataValidationError("Transform batchSize must be an integer between 1 and 5000");
  }
  return batchSize;
}

