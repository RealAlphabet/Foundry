import { randomUUID } from "node:crypto";
import type { Database as SQLiteDatabase } from "better-sqlite3";
import type {
  BackupCodeRepository,
  NewBackupCode
} from "../../core/repositories/index.js";
import { NotFoundError } from "../../core/services/index.js";
import type { BackupCode, BackupCodeMetadata, EntityId } from "../../core/types/index.js";

type BackupCodeRow = {
  id: string;
  user_id: string;
  code_hash: string;
  created_at: string;
  used_at: string | null;
  revoked_at: string | null;
};

export class SQLiteBackupCodeRepository implements BackupCodeRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async replaceForUser(userId: EntityId, codes: NewBackupCode[]): Promise<BackupCode[]> {
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.prepare(`
        UPDATE backup_codes SET revoked_at = ?
        WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL
      `).run(now, userId);

      const insert = this.db.prepare(`
        INSERT INTO backup_codes (id, user_id, code_hash, created_at, used_at, revoked_at)
        VALUES (?, ?, ?, ?, NULL, NULL)
      `);
      for (const code of codes) {
        insert.run(code.id ?? randomUUID(), userId, code.codeHash, now);
      }
    })();

    const rows = this.db.prepare(`
      SELECT * FROM backup_codes
      WHERE user_id = ? AND created_at = ? AND revoked_at IS NULL
      ORDER BY created_at DESC
    `).all(userId, now) as BackupCodeRow[];
    return rows.map(mapBackupCode);
  }

  async findActiveByHash(codeHash: string): Promise<BackupCode | null> {
    const row = this.db.prepare(`
      SELECT * FROM backup_codes
      WHERE code_hash = ? AND used_at IS NULL AND revoked_at IS NULL
    `).get(codeHash) as BackupCodeRow | undefined;
    return row ? mapBackupCode(row) : null;
  }

  async consume(id: EntityId, usedAt = new Date().toISOString()): Promise<BackupCode> {
    this.db.prepare(`
      UPDATE backup_codes SET used_at = ?
      WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL
    `).run(usedAt, id);
    const row = this.db.prepare("SELECT * FROM backup_codes WHERE id = ?").get(id) as BackupCodeRow | undefined;
    if (!row) throw new NotFoundError("Backup code not found");
    return mapBackupCode(row);
  }

  async countActiveByUserId(userId: EntityId): Promise<number> {
    const row = this.db.prepare(`
      SELECT COUNT(*) AS count FROM backup_codes
      WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL
    `).get(userId) as { count: number };
    return row.count;
  }

  async revokeAllForUser(userId: EntityId, revokedAt = new Date().toISOString()): Promise<void> {
    this.db.prepare(`
      UPDATE backup_codes SET revoked_at = ?
      WHERE user_id = ? AND revoked_at IS NULL
    `).run(revokedAt, userId);
  }

  async getMetadata(userId: EntityId): Promise<BackupCodeMetadata> {
    const remaining = await this.countActiveByUserId(userId);
    const created = this.db.prepare(`
      SELECT created_at FROM backup_codes
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(userId) as { created_at: string } | undefined;
    const used = this.db.prepare(`
      SELECT used_at FROM backup_codes
      WHERE user_id = ? AND used_at IS NOT NULL
      ORDER BY used_at DESC
      LIMIT 1
    `).get(userId) as { used_at: string } | undefined;

    return {
      remaining,
      createdAt: created?.created_at,
      lastUsedAt: used?.used_at
    };
  }
}

function mapBackupCode(row: BackupCodeRow): BackupCode {
  return {
    id: row.id,
    userId: row.user_id,
    codeHash: row.code_hash,
    createdAt: row.created_at,
    usedAt: row.used_at ?? undefined,
    revokedAt: row.revoked_at ?? undefined
  };
}
