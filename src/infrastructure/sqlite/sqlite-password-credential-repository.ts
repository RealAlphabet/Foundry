import type { Database as SQLiteDatabase } from "better-sqlite3";
import type {
  PasswordCredential,
  PasswordCredentialRepository
} from "../../core/repositories/index.js";
import { NotFoundError } from "../../core/services/index.js";

type CredentialRow = {
  user_id: string;
  password_hash: string;
  created_at: string;
  updated_at: string;
};

function mapCredential(row: CredentialRow): PasswordCredential {
  return {
    userId: row.user_id,
    passwordHash: row.password_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export class SQLitePasswordCredentialRepository implements PasswordCredentialRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async create(userId: string, passwordHash: string): Promise<PasswordCredential> {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO password_credentials (user_id, password_hash, created_at, updated_at)
      VALUES (?, ?, ?, ?)
    `).run(userId, passwordHash, now, now);
    return this.findByUserIdOrThrow(userId);
  }

  async findByUserId(userId: string): Promise<PasswordCredential | null> {
    const row = this.db.prepare("SELECT * FROM password_credentials WHERE user_id = ?").get(userId);
    return row ? mapCredential(row as CredentialRow) : null;
  }

  async updateHash(userId: string, passwordHash: string): Promise<PasswordCredential> {
    this.db.prepare(`
      UPDATE password_credentials
      SET password_hash = ?, updated_at = ?
      WHERE user_id = ?
    `).run(passwordHash, new Date().toISOString(), userId);
    return this.findByUserIdOrThrow(userId);
  }

  private async findByUserIdOrThrow(userId: string): Promise<PasswordCredential> {
    const credential = await this.findByUserId(userId);
    if (!credential) {
      throw new NotFoundError("Password credential not found");
    }
    return credential;
  }
}
