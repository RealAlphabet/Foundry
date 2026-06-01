import { randomUUID } from "node:crypto";
import type { Database as SQLiteDatabase } from "better-sqlite3";
import type { NewSession, SessionRepository } from "../../core/repositories/index.js";
import { NotFoundError } from "../../core/services/index.js";
import type { EntityId, Session } from "../../core/types/index.js";
import { mapSession } from "./mappers.js";

export class SQLiteSessionRepository implements SessionRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async create(input: NewSession): Promise<Session> {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO sessions (
        id, user_id, token_hash, user_agent, ip_address, created_at, expires_at, revoked_at
      )
      VALUES (@id, @userId, @tokenHash, @userAgent, @ipAddress, @createdAt, @expiresAt, NULL)
    `).run({
      id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      userAgent: input.context?.userAgent ?? null,
      ipAddress: input.context?.ipAddress ?? null,
      createdAt: now,
      expiresAt: input.expiresAt
    });
    return this.findByIdOrThrow(id);
  }

  async findById(id: EntityId): Promise<Session | null> {
    const row = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
    return row ? mapSession(row as Parameters<typeof mapSession>[0]) : null;
  }

  async findByTokenHash(tokenHash: string): Promise<Session | null> {
    const row = this.db.prepare("SELECT * FROM sessions WHERE token_hash = ?").get(tokenHash);
    return row ? mapSession(row as Parameters<typeof mapSession>[0]) : null;
  }

  async listByUserId(userId: EntityId): Promise<Session[]> {
    const rows = this.db
      .prepare("SELECT * FROM sessions WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId);
    return rows.map((row) => mapSession(row as Parameters<typeof mapSession>[0]));
  }

  async revoke(id: EntityId, revokedAt = new Date().toISOString()): Promise<Session> {
    this.db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?").run(revokedAt, id);
    return this.findByIdOrThrow(id);
  }

  private async findByIdOrThrow(id: EntityId): Promise<Session> {
    const session = await this.findById(id);
    if (!session) {
      throw new NotFoundError("Session not found");
    }
    return session;
  }
}
