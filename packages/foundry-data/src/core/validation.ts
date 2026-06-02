import { DataValidationError } from "./errors.js";
import type { AnyFieldDefinition, EntityDefinition, EntityFields } from "./entity.js";
import { resolveDefault } from "./entity.js";
import type { SubjectReference } from "./types.js";

const canonicalAmountPattern = /^-?(0|[1-9][0-9]*)$/;

export function applyDefaultsAndValidate<TEntity extends EntityDefinition<string, EntityFields>>(
  entity: TEntity,
  input: Record<string, unknown>,
  options?: { partial?: boolean }
): Record<string, unknown> {
  const output: Record<string, unknown> = {};

  for (const [fieldName, fieldDefinition] of Object.entries(entity.fields)) {
    const hasValue = Object.prototype.hasOwnProperty.call(input, fieldName);
    if (!hasValue && options?.partial) {
      continue;
    }
    const rawValue = hasValue ? input[fieldName] : resolveDefault(fieldDefinition);

    if (rawValue === undefined) {
      if (fieldDefinition.isNullable) {
        output[fieldName] = null;
        continue;
      }
      throw new DataValidationError(`Missing required field '${fieldName}'`, {
        entity: entity.name,
        field: fieldName
      });
    }

    output[fieldName] = validateFieldValue(entity.name, fieldName, fieldDefinition, rawValue);
  }

  for (const fieldName of Object.keys(input)) {
    if (!(fieldName in entity.fields)) {
      throw new DataValidationError(`Unknown field '${fieldName}'`, {
        entity: entity.name,
        field: fieldName
      });
    }
  }

  return output;
}

export function validateFieldValue(
  entityName: string,
  fieldName: string,
  fieldDefinition: AnyFieldDefinition,
  value: unknown
): unknown {
  if (value === null) {
    if (!fieldDefinition.isNullable) {
      throw new DataValidationError(`Field '${fieldName}' cannot be null`, { entity: entityName, field: fieldName });
    }
    return null;
  }

  switch (fieldDefinition.kind) {
    case "id":
    case "text":
    case "datetime":
    case "encryptedText": {
      assertNonEmptyString(value, entityName, fieldName);
      return value;
    }
    case "integer": {
      if (typeof value !== "number" || !Number.isSafeInteger(value)) {
        throw new DataValidationError(`Field '${fieldName}' must be a safe integer`, {
          entity: entityName,
          field: fieldName
        });
      }
      return value;
    }
    case "boolean": {
      if (typeof value !== "boolean") {
        throw new DataValidationError(`Field '${fieldName}' must be a boolean`, { entity: entityName, field: fieldName });
      }
      return value;
    }
    case "json": {
      assertJsonSerializable(value, entityName, fieldName);
      return value;
    }
    case "enum": {
      assertNonEmptyString(value, entityName, fieldName);
      if (!fieldDefinition.enumValues?.includes(value)) {
        throw new DataValidationError(`Field '${fieldName}' has an invalid enum value`, {
          entity: entityName,
          field: fieldName,
          allowed: fieldDefinition.enumValues
        });
      }
      return value;
    }
    case "amount": {
      assertNonEmptyString(value, entityName, fieldName);
      if (!canonicalAmountPattern.test(value)) {
        throw new DataValidationError(`Field '${fieldName}' must be a canonical minor-unit amount`, {
          entity: entityName,
          field: fieldName
        });
      }
      return value;
    }
    case "subjectRef": {
      assertSubjectReference(value, entityName, fieldName);
      return value;
    }
  }
}

function assertNonEmptyString(value: unknown, entityName: string, fieldName: string): asserts value is string {
  if (typeof value !== "string" || value.length === 0) {
    throw new DataValidationError(`Field '${fieldName}' must be a non-empty string`, {
      entity: entityName,
      field: fieldName
    });
  }
}

function assertSubjectReference(
  value: unknown,
  entityName: string,
  fieldName: string
): asserts value is SubjectReference {
  if (
    typeof value !== "object" ||
    value === null ||
    !("type" in value) ||
    !("id" in value) ||
    typeof value.type !== "string" ||
    value.type.length === 0 ||
    typeof value.id !== "string" ||
    value.id.length === 0
  ) {
    throw new DataValidationError(`Field '${fieldName}' must be a subject reference`, {
      entity: entityName,
      field: fieldName
    });
  }
}

function assertJsonSerializable(value: unknown, entityName: string, fieldName: string): void {
  try {
    JSON.stringify(value);
  } catch {
    throw new DataValidationError(`Field '${fieldName}' must be JSON serializable`, {
      entity: entityName,
      field: fieldName
    });
  }
}
