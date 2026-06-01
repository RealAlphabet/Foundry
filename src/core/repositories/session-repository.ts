import type { EntityId, RequestContext, Session } from "../types/index.js";

export interface NewSession {
  userId: EntityId;
  tokenHash: string;
  expiresAt: string;
  context?: RequestContext;
}

export interface SessionRepository {
  create(input: NewSession): Promise<Session>;
  findById(id: EntityId): Promise<Session | null>;
  findByTokenHash(tokenHash: string): Promise<Session | null>;
  listByUserId(userId: EntityId): Promise<Session[]>;
  revoke(id: EntityId, revokedAt?: string): Promise<Session>;
}
