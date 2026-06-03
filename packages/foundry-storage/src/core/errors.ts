import { DomainError } from "foundation-core";

export class StorageError extends DomainError {
  constructor(message: string, code: string, statusCode = 400) {
    super(message, code, statusCode);
  }
}

export class StorageNotFoundError extends StorageError {
  constructor(message = "Storage resource not found") {
    super(message, "storage_not_found", 404);
  }
}

export class StorageForbiddenError extends StorageError {
  constructor(message = "Storage access denied") {
    super(message, "storage_forbidden", 403);
  }
}
