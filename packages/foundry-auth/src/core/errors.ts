import { DomainError } from "foundation-core";

export class UnauthorizedError extends DomainError {
  constructor(message = "Unauthorized") {
    super(message, "unauthorized", 401);
  }
}
