import { randomUUID } from "node:crypto";
import type { Database as SQLiteDatabase } from "better-sqlite3";
import type {
  NewOAuthConnection,
  OAuthConnectionRepository
} from "../../core/repositories/index.js";
import type { EntityId, OAuthConnection, OAuthProvider } from "../../core/types/index.js";
import { mapOAuthConnection } from "./mappers.js";

export class SQLiteOAuthConnectionRepository implements OAuthConnectionRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async create(input: NewOAuthConnection): Promise<OAuthConnection> {
    const existing = await this.findByProviderUser(input.provider, input.providerUserId);
    if (existing) {
      this.db.prepare(`
        UPDATE oauth_connections
        SET access_token_encrypted = @accessTokenEncrypted,
            refresh_token_encrypted = @refreshTokenEncrypted,
            scopes_json = @scopesJson
        WHERE id = @id
      `).run({
        id: existing.id,
        accessTokenEncrypted: input.accessTokenEncrypted,
        refreshTokenEncrypted: input.refreshTokenEncrypted ?? null,
        scopesJson: JSON.stringify(input.scopes)
      });
      return this.findByIdOrThrow(existing.id);
    }

    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO oauth_connections (
        id, user_id, provider, provider_user_id, access_token_encrypted,
        refresh_token_encrypted, scopes_json, created_at
      )
      VALUES (
        @id, @userId, @provider, @providerUserId, @accessTokenEncrypted,
        @refreshTokenEncrypted, @scopesJson, @createdAt
      )
    `).run({
      id,
      userId: input.userId,
      provider: input.provider,
      providerUserId: input.providerUserId,
      accessTokenEncrypted: input.accessTokenEncrypted,
      refreshTokenEncrypted: input.refreshTokenEncrypted ?? null,
      scopesJson: JSON.stringify(input.scopes),
      createdAt: new Date().toISOString()
    });

    return this.findByIdOrThrow(id);
  }

  async findById(id: EntityId): Promise<OAuthConnection | null> {
    const row = this.db.prepare("SELECT * FROM oauth_connections WHERE id = ?").get(id);
    return row ? mapOAuthConnection(row as Parameters<typeof mapOAuthConnection>[0]) : null;
  }

  async findByProviderUser(
    provider: OAuthProvider,
    providerUserId: string
  ): Promise<OAuthConnection | null> {
    const row = this.db
      .prepare("SELECT * FROM oauth_connections WHERE provider = ? AND provider_user_id = ?")
      .get(provider, providerUserId);
    return row ? mapOAuthConnection(row as Parameters<typeof mapOAuthConnection>[0]) : null;
  }

  async listByUserId(userId: EntityId): Promise<OAuthConnection[]> {
    const rows = this.db
      .prepare("SELECT * FROM oauth_connections WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId);
    return rows.map((row) => mapOAuthConnection(row as Parameters<typeof mapOAuthConnection>[0]));
  }

  async delete(id: EntityId): Promise<void> {
    this.db.prepare("DELETE FROM oauth_connections WHERE id = ?").run(id);
  }

  private async findByIdOrThrow(id: EntityId): Promise<OAuthConnection> {
    const connection = await this.findById(id);
    if (!connection) {
      throw new Error("OAuth connection not found after write");
    }
    return connection;
  }
}
