import { randomUUID } from "node:crypto";
import type { Database as SQLiteDatabase } from "better-sqlite3";
import type { UserRepository } from "../../core/repositories/index.js";
import { NotFoundError } from "../../core/services/index.js";
import type { EntityId, NewUser, User, UserPatch } from "../../core/types/index.js";
import { mapUser } from "./mappers.js";

export class SQLiteUserRepository implements UserRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async create(input: NewUser): Promise<User> {
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO users (id, email, username, display_name, avatar_url, created_at, updated_at)
      VALUES (@id, @email, @username, @displayName, @avatarUrl, @createdAt, @updatedAt)
    `).run({
      id,
      email: input.email.toLowerCase(),
      username: input.username,
      displayName: input.displayName,
      avatarUrl: input.avatarUrl ?? null,
      createdAt: now,
      updatedAt: now
    });
    return this.findByIdOrThrow(id);
  }

  async findById(id: EntityId): Promise<User | null> {
    const row = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    return row ? mapUser(row as Parameters<typeof mapUser>[0]) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const row = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase());
    return row ? mapUser(row as Parameters<typeof mapUser>[0]) : null;
  }

  async findByUsername(username: string): Promise<User | null> {
    const row = this.db.prepare("SELECT * FROM users WHERE username = ?").get(username);
    return row ? mapUser(row as Parameters<typeof mapUser>[0]) : null;
  }

  async update(id: EntityId, patch: UserPatch): Promise<User> {
    const current = await this.findByIdOrThrow(id);
    this.db.prepare(`
      UPDATE users
      SET email = @email,
          username = @username,
          display_name = @displayName,
          avatar_url = @avatarUrl,
          updated_at = @updatedAt
      WHERE id = @id
    `).run({
      id,
      email: (patch.email ?? current.email).toLowerCase(),
      username: patch.username ?? current.username,
      displayName: patch.displayName ?? current.displayName,
      avatarUrl: patch.avatarUrl === undefined ? current.avatarUrl ?? null : patch.avatarUrl,
      updatedAt: new Date().toISOString()
    });
    return this.findByIdOrThrow(id);
  }

  private async findByIdOrThrow(id: EntityId): Promise<User> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundError("User not found");
    }
    return user;
  }
}
