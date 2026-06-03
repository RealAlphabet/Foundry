import type { EntityId, TotpSecret } from "./types.js";

export interface TotpSecretRepository {
  save(userId: EntityId, secretEncrypted: string): Promise<TotpSecret>;
  findByUserId(userId: EntityId): Promise<TotpSecret | null>;
  delete(userId: EntityId): Promise<void>;
}
