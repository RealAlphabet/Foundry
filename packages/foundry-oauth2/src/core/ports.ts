import { DomainError } from "foundation-core";
import type { SubjectReference } from "foundry-governance";

export type OAuth2EntityId = string;
export type OAuth2ISODateString = string;

export interface OAuth2ProvisionedUser {
  id: string;
  [key: string]: unknown;
}

export interface OAuth2AuthResult {
  user?: unknown;
  session: unknown;
  token: string;
}

export interface OAuth2SessionIssuer {
  issue(input: {
    user?: unknown;
    subject?: SubjectReference;
    context?: {
      ipAddress?: string;
      userAgent?: string;
    };
    metadata?: Record<string, unknown>;
  }): Promise<OAuth2AuthResult>;
}

export class OAuth2UnauthorizedError extends DomainError {
  constructor(message = "Unauthorized") {
    super(message, "unauthorized", 401);
  }
}
