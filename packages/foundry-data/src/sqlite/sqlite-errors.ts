import { DataConstraintError } from "../core/errors.js";

export function normalizeSqliteError(error: unknown, entity: string): Error {
  if (error instanceof Error && error.message.includes("UNIQUE constraint failed")) {
    return new DataConstraintError("Unique constraint failed", { entity, cause: error.message });
  }
  return error instanceof Error ? error : new Error(String(error));
}

