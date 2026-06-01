import type { EntityId, ISODateString } from "../types/index.js";

export interface PasswordCredential {
  userId: EntityId;
  passwordHash: string;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export interface PasswordCredentialRepository {
  create(userId: EntityId, passwordHash: string): Promise<PasswordCredential>;
  findByUserId(userId: EntityId): Promise<PasswordCredential | null>;
  updateHash(userId: EntityId, passwordHash: string): Promise<PasswordCredential>;
}
