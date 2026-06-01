import type { BackupCode, BackupCodeMetadata, EntityId } from "../types/index.js";

export interface NewBackupCode {
  id?: EntityId;
  userId: EntityId;
  codeHash: string;
}

export interface BackupCodeRepository {
  replaceForUser(userId: EntityId, codes: NewBackupCode[]): Promise<BackupCode[]>;
  findActiveByHash(codeHash: string): Promise<BackupCode | null>;
  consume(id: EntityId, usedAt?: string): Promise<BackupCode>;
  countActiveByUserId(userId: EntityId): Promise<number>;
  revokeAllForUser(userId: EntityId, revokedAt?: string): Promise<void>;
  getMetadata(userId: EntityId): Promise<BackupCodeMetadata>;
}
