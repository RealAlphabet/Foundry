export class DomainError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode = 400
  ) {
    super(message);
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = "Unauthorized") {
    super(message, "unauthorized", 401);
  }
}

export class NotFoundError extends DomainError {
  constructor(message = "Resource not found") {
    super(message, "not_found", 404);
  }
}

export class ConflictError extends DomainError {
  constructor(message = "Resource already exists") {
    super(message, "conflict", 409);
  }
}
