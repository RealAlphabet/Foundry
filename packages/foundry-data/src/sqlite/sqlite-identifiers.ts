import { DataValidationError } from "../core/errors.js";

export function quoteIdentifier(identifier: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(identifier)) {
    throw new DataValidationError(`Invalid SQL identifier '${identifier}'`);
  }
  return `"${identifier}"`;
}

export function toSnakeCase(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

