import type { EntityDefinition, EntityFields } from "../core/entity.js";
import { fromSqlValue } from "./sqlite-codec.js";
import { toSnakeCase } from "./sqlite-identifiers.js";
import type { ColumnDefinition } from "./sqlite-schema.js";

export function flattenRecord(
  entity: EntityDefinition<string, EntityFields>,
  record: Record<string, unknown>
): Record<string, unknown> {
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

export function inflateRow(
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

