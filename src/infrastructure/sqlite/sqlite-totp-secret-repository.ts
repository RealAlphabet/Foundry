import type { Database as SQLiteDatabase } from "better-sqlite3";
import type { TotpSecretRepository } from "../../core/repositories/index.js";
import type { EntityId, TotpSecret } from "../../core/types/index.js";
import { mapTotpSecret } from "./mappers.js";

export class SQLiteTotpSecretRepository implements TotpSecretRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async save(userId: EntityId, secretEncrypted: string): Promise<TotpSecret> {
    const enabledAt = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO totp_secrets (user_id, secret_encrypted, enabled_at)
      VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        secret_encrypted = excluded.secret_encrypted,
        enabled_at = excluded.enabled_at
    `).run(userId, secretEncrypted, enabledAt);
    return this.findByUserId(userId) as Promise<TotpSecret>;
  }

  async findByUserId(userId: EntityId): Promise<TotpSecret | null> {
    const row = this.db.prepare("SELECT * FROM totp_secrets WHERE user_id = ?").get(userId);
    return row ? mapTotpSecret(row as Parameters<typeof mapTotpSecret>[0]) : null;
  }

  async delete(userId: EntityId): Promise<void> {
    this.db.prepare("DELETE FROM totp_secrets WHERE user_id = ?").run(userId);
  }
}
