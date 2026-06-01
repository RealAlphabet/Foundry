import { randomUUID } from "node:crypto";
import type { Database as SQLiteDatabase } from "better-sqlite3";
import type { NewPasskey, PasskeyRepository } from "../../core/repositories/index.js";
import type { EntityId, Passkey } from "../../core/types/index.js";

type PasskeyRow = {
  id: string;
  user_id: string;
  credential_id: string;
  name: string;
  public_key: string;
  counter: number;
  transports_json: string;
  created_at: string;
  last_used_at: string | null;
};

export class SQLitePasskeyRepository implements PasskeyRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async create(input: NewPasskey): Promise<Passkey> {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO passkeys (
        id, user_id, credential_id, name, public_key, counter, transports_json, created_at, last_used_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)
    `).run(
      id,
      input.userId,
      input.credentialId,
      input.name,
      input.publicKey,
      input.counter ?? 0,
      JSON.stringify(input.transports ?? []),
      now
    );
    return (await this.findByCredentialId(input.credentialId)) as Passkey;
  }

  async listByUserId(userId: EntityId): Promise<Passkey[]> {
    const rows = this.db.prepare(`
      SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at DESC
    `).all(userId) as PasskeyRow[];
    return rows.map(mapPasskey);
  }

  async findByCredentialId(credentialId: string): Promise<Passkey | null> {
    const row = this.db.prepare("SELECT * FROM passkeys WHERE credential_id = ?").get(credentialId) as PasskeyRow | undefined;
    return row ? mapPasskey(row) : null;
  }

  async delete(userId: EntityId, id: EntityId): Promise<void> {
    this.db.prepare("DELETE FROM passkeys WHERE user_id = ? AND id = ?").run(userId, id);
  }

  async countByUserId(userId: EntityId): Promise<number> {
    const row = this.db.prepare("SELECT COUNT(*) AS count FROM passkeys WHERE user_id = ?").get(userId) as { count: number };
    return row.count;
  }

  async updateCounter(id: EntityId, counter: number, lastUsedAt = new Date().toISOString()): Promise<Passkey> {
    this.db.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?").run(counter, lastUsedAt, id);
    const row = this.db.prepare("SELECT * FROM passkeys WHERE id = ?").get(id) as PasskeyRow;
    return mapPasskey(row);
  }
}

function mapPasskey(row: PasskeyRow): Passkey {
  return {
    id: row.id,
    userId: row.user_id,
    credentialId: row.credential_id,
    name: row.name,
    publicKey: row.public_key,
    counter: row.counter,
    transports: JSON.parse(row.transports_json),
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at ?? undefined
  };
}
