import type { EntityId, ISODateString } from "./common.js";

export interface Session {
  id: EntityId;
  userId: EntityId;
  tokenHash: string;
  userAgent?: string;
  ipAddress?: string;
  createdAt: ISODateString;
  expiresAt: ISODateString;
  revokedAt?: ISODateString;
}

export interface PublicSession {
  id: EntityId;
  userId: EntityId;
  userAgent?: string;
  ipAddress?: string;
  createdAt: ISODateString;
  expiresAt: ISODateString;
  revokedAt?: ISODateString;
}

export function toPublicSession(session: Session): PublicSession {
  return {
    id: session.id,
    userId: session.userId,
    userAgent: session.userAgent,
    ipAddress: session.ipAddress,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
    revokedAt: session.revokedAt
  };
}
