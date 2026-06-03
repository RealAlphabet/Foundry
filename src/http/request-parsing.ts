import { DomainError } from "../core/services/errors.js";

export function routeParam(value: string | string[] | undefined, name = "route parameter"): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new DomainError(`Missing ${name}`, "invalid_route_parameter", 400);
  }
  return value;
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new DomainError(`${field} is required`, "validation_error", 400);
  }
  return value;
}

export function optionalInteger(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new DomainError("Expected a positive integer", "validation_error", 400);
  }
  return parsed;
}

export function optionalRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new DomainError("Expected an object", "validation_error", 400);
  }
  return value as Record<string, unknown>;
}

export function paginationFromQuery(query: Record<string, unknown>): { limit?: number; cursor?: string } {
  return {
    limit: optionalInteger(query.limit),
    cursor: optionalString(query.cursor)
  };
}
