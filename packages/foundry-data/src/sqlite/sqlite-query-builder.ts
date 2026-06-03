import { decodeCursor, encodeCursor } from "../core/cursor.js";
import { DataValidationError } from "../core/errors.js";
import type { EntityDefinition, EntityFields } from "../core/entity.js";
import type { ListQuery, QueryOrder, QueryWhere } from "../core/types.js";
import { toSqlValue } from "./sqlite-codec.js";
import { quoteIdentifier } from "./sqlite-identifiers.js";
import { columnForPath, columnsForEntity, type ColumnDefinition, primaryFieldName } from "./sqlite-schema.js";

export function buildSelectSql(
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

export function buildWhereSql(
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

export function buildCursorWhere(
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

export function buildCursorWhereFromEncoded(
  entity: EntityDefinition<string, EntityFields>,
  orderBy: QueryOrder<Record<string, unknown>>[],
  cursor: string
): { where: QueryWhere<Record<string, unknown>> } {
  return buildCursorWhere(entity, orderBy, decodeCursor(cursor).values);
}

export function cursorForRecord(orderBy: QueryOrder<Record<string, unknown>>[], record: Record<string, unknown>): string {
  return encodeCursor(orderBy.map((order) => valueAtPath(record, order.field)));
}

export function mergeWhere(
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

export function normalizeOrderBy(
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

export function normalizeLimit(limit = 50): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new DataValidationError("Query limit must be an integer between 1 and 500");
  }
  return limit;
}

export function normalizeInternalFetchLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > 501) {
    throw new DataValidationError("Internal query fetch limit must be an integer between 1 and 501");
  }
  return limit;
}

function defaultOrderBy(entity: EntityDefinition<string, EntityFields>): QueryOrder<Record<string, unknown>>[] {
  if ("createdAt" in entity.fields) {
    return [{ field: "createdAt", direction: "desc" }, { field: primaryFieldName(entity), direction: "desc" }];
  }
  return [{ field: primaryFieldName(entity), direction: "asc" }];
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

