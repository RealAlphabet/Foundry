import type { EntityId, Passkey } from "../types/index.js";

export interface NewPasskey {
  userId: EntityId;
  credentialId: string;
  name: string;
  publicKey: string;
  counter?: number;
  transports?: string[];
}

export interface PasskeyRepository {
  create(input: NewPasskey): Promise<Passkey>;
  listByUserId(userId: EntityId): Promise<Passkey[]>;
  findByCredentialId(credentialId: string): Promise<Passkey | null>;
  delete(userId: EntityId, id: EntityId): Promise<void>;
  countByUserId(userId: EntityId): Promise<number>;
  updateCounter(id: EntityId, counter: number, lastUsedAt?: string): Promise<Passkey>;
}
