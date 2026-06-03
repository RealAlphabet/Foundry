import type { DataStore, EntityRecord } from "foundry-data";
import type { EntityId } from "foundry-auth";
import type { NewOAuthConnection, OAuthConnection, OAuthConnectionRepository, OAuthProvider } from "../../core/index.js";
import { oauth2ConnectionEntity } from "../../entities.js";

export interface DataOAuth2Repositories {
  connections: OAuthConnectionRepository;
}

export function createDataOAuth2Repositories(data: DataStore): DataOAuth2Repositories {
  return {
    connections: new DataOAuthConnectionRepository(data)
  };
}

export class DataOAuthConnectionRepository implements OAuthConnectionRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: NewOAuthConnection): Promise<OAuthConnection> {
    const existing = await this.findByProviderUser(input.provider, input.providerUserId);
    if (existing) {
      const record = await this.data.repo(oauth2ConnectionEntity).update(existing.id, {
        userId: input.userId,
        accessTokenEncrypted: input.accessTokenEncrypted,
        refreshTokenEncrypted: input.refreshTokenEncrypted ?? null,
        scopes: input.scopes,
        updatedAt: now(),
        disabledAt: null
      });
      return mapConnectionRecord(record);
    }

    const record = await this.data.repo(oauth2ConnectionEntity).create({
      userId: input.userId,
      provider: input.provider,
      providerUserId: input.providerUserId,
      accessTokenEncrypted: input.accessTokenEncrypted,
      refreshTokenEncrypted: input.refreshTokenEncrypted ?? null,
      scopes: input.scopes,
      createdAt: now(),
      updatedAt: null,
      disabledAt: null
    });
    return mapConnectionRecord(record);
  }

  async findById(id: EntityId): Promise<OAuthConnection | null> {
    const record = await this.data.repo(oauth2ConnectionEntity).findById(id);
    return record && !record.disabledAt ? mapConnectionRecord(record) : null;
  }

  async findByProviderUser(provider: OAuthProvider, providerUserId: string): Promise<OAuthConnection | null> {
    const rows = await this.data.repo(oauth2ConnectionEntity).list({
      where: { provider, providerUserId, disabledAt: { isNull: true } },
      limit: 1
    });
    return rows[0] ? mapConnectionRecord(rows[0]) : null;
  }

  async listByUserId(userId: EntityId): Promise<OAuthConnection[]> {
    const rows = await this.data.repo(oauth2ConnectionEntity).list({
      where: { userId, disabledAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return rows.map(mapConnectionRecord);
  }

  async delete(id: EntityId): Promise<void> {
    const record = await this.data.repo(oauth2ConnectionEntity).findById(id);
    if (record) {
      await this.data.repo(oauth2ConnectionEntity).update(id, { disabledAt: now() });
    }
  }
}

type OAuthConnectionRecord = EntityRecord<typeof oauth2ConnectionEntity>;

function mapConnectionRecord(record: OAuthConnectionRecord): OAuthConnection {
  return {
    id: record.id,
    userId: record.userId,
    provider: record.provider,
    providerUserId: record.providerUserId,
    accessTokenEncrypted: record.accessTokenEncrypted,
    refreshTokenEncrypted: record.refreshTokenEncrypted ?? undefined,
    scopes: record.scopes,
    createdAt: record.createdAt
  };
}

function now(): string {
  return new Date().toISOString();
}
