import type { EntityId, ISODateString } from "./common.js";

export interface BackupCode {
  id: EntityId;
  userId: EntityId;
  codeHash: string;
  createdAt: ISODateString;
  usedAt?: ISODateString;
  revokedAt?: ISODateString;
}

export interface BackupCodeMetadata {
  remaining: number;
  createdAt?: ISODateString;
  lastUsedAt?: ISODateString;
}
