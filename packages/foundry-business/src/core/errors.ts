import { DomainError } from "foundation-core";

export class BusinessError extends DomainError {
  constructor(message: string, code: string, statusCode = 400) {
    super(message, code, statusCode);
  }
}
