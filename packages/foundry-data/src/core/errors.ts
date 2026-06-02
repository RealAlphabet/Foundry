export class FoundryDataError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "FoundryDataError";
  }
}

export class DataValidationError extends FoundryDataError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "DATA_VALIDATION_ERROR", details);
    this.name = "DataValidationError";
  }
}

export class DataConstraintError extends FoundryDataError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "DATA_CONSTRAINT_ERROR", details);
    this.name = "DataConstraintError";
  }
}

export class DataNotFoundError extends FoundryDataError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "DATA_NOT_FOUND", details);
    this.name = "DataNotFoundError";
  }
}

export class DataMigrationError extends FoundryDataError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "DATA_MIGRATION_ERROR", details);
    this.name = "DataMigrationError";
  }
}

export class DataTransactionError extends FoundryDataError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "DATA_TRANSACTION_ERROR", details);
    this.name = "DataTransactionError";
  }
}
